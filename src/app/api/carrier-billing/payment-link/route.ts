import { type NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getActiveCompanyCookie, resolveTenantContext } from '@/services/tenantContextService';
import { canAccessCarrierBilling } from '@/lib/validations/carrierBilling';
import {
  assertTestOnlyStripeConfig,
  buildStripeCheckoutParams,
  generatePaymentLinkToken,
  validatePaymentLinkEligibility,
} from '@/lib/validations/carrierPaymentGateway';

const STRIPE_CHECKOUT_URL = 'https://api.stripe.com/v1/checkout/sessions';

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json(
        { error: 'No autorizado. Se requiere inicio de sesión.' },
        { status: 401 }
      );
    }

    const cookieHeader = req.headers.get('cookie') || '';
    const preferredCompanyId = getActiveCompanyCookie(cookieHeader);
    const tenantCtx = await resolveTenantContext(supabase, preferredCompanyId);

    if (!tenantCtx || !tenantCtx.activeCompanyId || !tenantCtx.activeCompany) {
      return NextResponse.json(
        { error: 'Selecciona una empresa activa autorizada para generar enlaces de cobro.' },
        { status: 403 }
      );
    }

    const permissions = canAccessCarrierBilling({
      perfilOperativo: tenantCtx.perfilOperativo,
      modules: tenantCtx.activeModules,
      membershipRole: tenantCtx.membershipRole,
      isAdmin: tenantCtx.isPlatformAdmin,
      isDriverPortalSession: false,
    });

    if (!permissions.canManagePayments) {
      return NextResponse.json(
        {
          error:
            permissions.denialReason ||
            'No tienes permisos para generar enlaces de cobro en esta empresa.',
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Cuerpo de solicitud inválido.' }, { status: 400 });
    }

    const invoiceId = Number(body.invoice_id);
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
      return NextResponse.json({ error: 'ID de factura inválido.' }, { status: 400 });
    }

    const activeCompanyId = tenantCtx.activeCompanyId;
    const idempotencyKey =
      typeof body.idempotency_key === 'string' && body.idempotency_key.trim()
        ? body.idempotency_key.trim()
        : null;

    if (idempotencyKey) {
      const { data: existingLink } = await supabase
        .from('carrier_payment_links')
        .select('*')
        .eq('company_id', activeCompanyId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (existingLink) {
        return NextResponse.json({ paymentLink: existingLink, idempotent: true }, { status: 200 });
      }
    }

    const { data: invoice, error: invErr } = await supabase
      .from('carrier_invoices')
      .select('*')
      .eq('id', invoiceId)
      .eq('company_id', activeCompanyId)
      .maybeSingle();

    if (invErr || !invoice) {
      return NextResponse.json(
        { error: 'Factura no encontrada o sin acceso en la empresa activa.' },
        { status: 404 }
      );
    }

    const requestedAmount =
      body.amount !== undefined && body.amount !== null ? Number(body.amount) : undefined;

    let normalizedAmount: number;
    let gatewayMode: ReturnType<typeof assertTestOnlyStripeConfig>;

    try {
      normalizedAmount = validatePaymentLinkEligibility(invoice, requestedAmount);
      gatewayMode = assertTestOnlyStripeConfig({
        secretKey: process.env.STRIPE_SECRET_KEY,
        stripeAccountId: tenantCtx.activeCompany.stripe_account_id,
        forceSandbox: Boolean(body.force_sandbox),
      });
    } catch (validationErr: any) {
      return NextResponse.json(
        { error: validationErr?.message || 'Parámetros de enlace de cobro inválidos.' },
        { status: 400 }
      );
    }

    const token = generatePaymentLinkToken();
    const origin = req.nextUrl.origin;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    let checkoutUrl = `${origin}/public/pay-invoice/${token}`;
    let providerSessionId = `sim_${token.slice(9, 25)}`;

    if (gatewayMode.provider === 'stripe_test' && gatewayMode.secretKey) {
      const stripeParams = buildStripeCheckoutParams({
        invoiceId: invoice.id,
        companyId: activeCompanyId,
        invoiceNumber: invoice.invoice_number,
        issuerName: invoice.issuer_name,
        amount: normalizedAmount,
        token,
        successUrl: `${origin}/residuos/facturacion-transporte?payment=success&invoice=${invoice.id}`,
        cancelUrl: `${origin}/residuos/facturacion-transporte?payment=cancelled&invoice=${invoice.id}`,
      });

      const stripeHeaders: Record<string, string> = {
        Authorization: `Bearer ${gatewayMode.secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': idempotencyKey || token,
      };
      if (gatewayMode.stripeAccountId) {
        // Liquidación directa al transportista sin custodia de fondos en ResiGest (PSD2)
        stripeHeaders['Stripe-Account'] = gatewayMode.stripeAccountId;
      }

      const stripeRes = await fetch(STRIPE_CHECKOUT_URL, {
        method: 'POST',
        headers: stripeHeaders,
        body: stripeParams.toString(),
      });

      const stripeJson = await stripeRes.json().catch(() => ({}));
      if (!stripeRes.ok || !stripeJson?.url || !stripeJson?.id) {
        return NextResponse.json(
          {
            error:
              stripeJson?.error?.message ||
              'Error al crear sesión de prueba en Stripe Checkout.',
          },
          { status: 502 }
        );
      }

      if (stripeJson.livemode === true) {
        return NextResponse.json(
          {
            error:
              'Seguridad Fase 2C: Stripe devolvió una sesión productiva (livemode=true). Operación cancelada.',
          },
          { status: 400 }
        );
      }

      checkoutUrl = String(stripeJson.url);
      providerSessionId = String(stripeJson.id);
    }

    const { data: createdLink, error: insertErr } = await supabase
      .from('carrier_payment_links')
      .insert([
        {
          user_id: user.id,
          company_id: activeCompanyId,
          invoice_id: invoice.id,
          token,
          provider: gatewayMode.provider,
          provider_session_id: providerSessionId,
          provider_account_id: gatewayMode.stripeAccountId,
          checkout_url: checkoutUrl,
          amount: normalizedAmount,
          currency: 'EUR',
          status: 'activo',
          is_test_mode: true,
          expires_at: expiresAt,
          idempotency_key: idempotencyKey,
        },
      ])
      .select()
      .single();

    if (insertErr) {
      return NextResponse.json(
        { error: `No se pudo guardar el enlace de pago: ${insertErr.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ paymentLink: createdLink }, { status: 201 });
  } catch (err: any) {
    console.error('Error en POST /api/carrier-billing/payment-link:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al generar el enlace de cobro.' },
      { status: 500 }
    );
  }
}
