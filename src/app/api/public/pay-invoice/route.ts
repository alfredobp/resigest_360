import { type NextRequest, NextResponse } from 'next/server';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { clientIp, rateLimit } from '@/lib/rateLimit';
import { deriveCollectionStatus, roundCurrency } from '@/lib/validations/carrierBilling';
import { SAFE_PAYMENT_TOKEN_REGEX } from '@/lib/validations/carrierPaymentGateway';
import type {
  CarrierInvoicePayment,
  PaymentLinkStatus,
  PublicInvoicePaymentSummary,
  SandboxPaymentAction,
} from '@/types/carrierBilling';

function getAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }
  return createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function buildPublicSummary(link: any, invoice: any): PublicInvoicePaymentSummary {
  return {
    token: link.token,
    provider: link.provider,
    status: link.status as PaymentLinkStatus,
    amount: Number(link.amount),
    currency: link.currency || 'EUR',
    is_test_mode: Boolean(link.is_test_mode),
    last_error: link.last_error || null,
    expires_at: link.expires_at || null,
    invoice: {
      id: invoice.id,
      invoice_number: invoice.invoice_number,
      issue_date: invoice.issue_date,
      due_date: invoice.due_date,
      issuer_name: invoice.issuer_name,
      issuer_nif: invoice.issuer_nif,
      payer_name: invoice.payer_name,
      payer_nif: invoice.payer_nif,
      total_amount: Number(invoice.total_amount),
      paid_amount: Number(invoice.paid_amount),
      pending_amount: Number(invoice.pending_amount),
      collection_status: invoice.collection_status,
    },
  };
}

const VALID_ACTIONS = new Set<SandboxPaymentAction>([
  'simular_cobro_total',
  'simular_cobro_parcial',
  'simular_fallo',
  'simular_devolucion',
]);

export async function GET(req: NextRequest) {
  const ip = clientIp(req.headers);
  if (!rateLimit(`get-public-pay-invoice:${ip}`, 30, 60_000)) {
    return NextResponse.json(
      { error: 'Demasiadas consultas. Inténtalo de nuevo en un minuto.' },
      { status: 429 }
    );
  }

  const token = (req.nextUrl.searchParams.get('token') || '').trim();
  if (!SAFE_PAYMENT_TOKEN_REGEX.test(token)) {
    return NextResponse.json({ error: 'Token de enlace de pago inválido.' }, { status: 400 });
  }

  const admin = getAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Servicio de pasarela en servidor no configurado.' },
      { status: 503 }
    );
  }

  const { data: link, error: linkErr } = await admin
    .from('carrier_payment_links')
    .select('*')
    .eq('token', token)
    .maybeSingle();

  if (linkErr || !link) {
    return NextResponse.json({ error: 'Enlace de pago no encontrado.' }, { status: 404 });
  }

  const { data: invoice, error: invErr } = await admin
    .from('carrier_invoices')
    .select('*')
    .eq('id', link.invoice_id)
    .eq('company_id', link.company_id)
    .maybeSingle();

  if (invErr || !invoice) {
    return NextResponse.json({ error: 'Factura asociada no disponible.' }, { status: 404 });
  }

  if (link.expires_at && new Date(link.expires_at) < new Date() && link.status === 'activo') {
    await admin
      .from('carrier_payment_links')
      .update({ status: 'expirado', updated_at: new Date().toISOString() })
      .eq('id', link.id);
    link.status = 'expirado';
  }

  return NextResponse.json(buildPublicSummary(link, invoice), { status: 200 });
}

export async function POST(req: NextRequest) {
  const ip = clientIp(req.headers);
  if (!rateLimit(`post-public-pay-invoice:${ip}`, 20, 60_000)) {
    return NextResponse.json(
      { error: 'Demasiadas operaciones de simulación. Espera un minuto.' },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Cuerpo de solicitud inválido.' }, { status: 400 });
  }

  const token = String(body.token || '').trim();
  const action = String(body.action || '').trim() as SandboxPaymentAction;
  const method =
    body.method === 'domiciliacion' ? 'domiciliacion' : 'tarjeta_externa';
  const eventId =
    typeof body.eventId === 'string' && body.eventId.trim()
      ? body.eventId.trim().slice(0, 120)
      : null;

  if (!SAFE_PAYMENT_TOKEN_REGEX.test(token)) {
    return NextResponse.json({ error: 'Token de enlace de pago inválido.' }, { status: 400 });
  }
  if (!VALID_ACTIONS.has(action)) {
    return NextResponse.json({ error: 'Acción de simulación no reconocida.' }, { status: 400 });
  }

  const admin = getAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Servicio de pasarela en servidor no configurado.' },
      { status: 503 }
    );
  }

  const { data: link, error: linkErr } = await admin
    .from('carrier_payment_links')
    .select('*')
    .eq('token', token)
    .maybeSingle();

  if (linkErr || !link) {
    return NextResponse.json({ error: 'Enlace de pago no encontrado.' }, { status: 404 });
  }

  if (!link.is_test_mode || link.provider !== 'sandbox_simulado') {
    return NextResponse.json(
      { error: 'La simulación directa solo está permitida en enlaces del Simulador Sandbox.' },
      { status: 400 }
    );
  }

  if (link.status === 'cancelado' || link.status === 'expirado') {
    return NextResponse.json(
      { error: `Este enlace de pago está ${link.status} y no admite operaciones.` },
      { status: 409 }
    );
  }

  const { data: invoice, error: invErr } = await admin
    .from('carrier_invoices')
    .select('*')
    .eq('id', link.invoice_id)
    .eq('company_id', link.company_id)
    .maybeSingle();

  if (invErr || !invoice) {
    return NextResponse.json({ error: 'Factura asociada no disponible.' }, { status: 404 });
  }

  // Idempotencia por eventId externo (evita duplicar cobros o devoluciones ante reintentos)
  if (eventId) {
    const { data: existingPayment } = await admin
      .from('carrier_invoice_payments')
      .select('id')
      .eq('company_id', link.company_id)
      .eq('external_event_id', eventId)
      .maybeSingle();

    if (existingPayment) {
      return NextResponse.json(
        {
          summary: buildPublicSummary(link, invoice),
          message: 'Evento ya procesado previamente (idempotente).',
          idempotent: true,
        },
        { status: 200 }
      );
    }
  }

  const now = new Date().toISOString();
  const todayIso = now.split('T')[0];

  // Comprobación #6 del Anexo: un intento fallido queda rechazado/fallido sin alterar el saldo ni marcar cobrado
  if (action === 'simular_fallo') {
    const errorMsg =
      'Simulación de operación denegada por entidad emisora (Modo Prueba). La factura permanece pendiente sin cargo.';
    const { data: failedLink } = await admin
      .from('carrier_payment_links')
      .update({
        status: 'fallido',
        last_error: errorMsg,
        updated_at: now,
      })
      .eq('id', link.id)
      .select()
      .single();

    return NextResponse.json(
      {
        summary: buildPublicSummary(failedLink || { ...link, status: 'fallido', last_error: errorMsg }, invoice),
        message: errorMsg,
      },
      { status: 200 }
    );
  }

  if (action === 'simular_devolucion') {
    const paidAmount = roundCurrency(Number(invoice.paid_amount) || 0);
    if (paidAmount <= 0) {
      return NextResponse.json(
        { error: 'La factura aún no tiene importe cobrado sobre el que simular una devolución.' },
        { status: 400 }
      );
    }

    const refundRef = `SIM-REV-${link.token.slice(-8).toUpperCase()}`;
    const { error: insErr } = await admin.from('carrier_invoice_payments').insert([
      {
        invoice_id: invoice.id,
        user_id: link.user_id,
        company_id: link.company_id,
        entry_type: 'devolucion',
        payment_date: todayIso,
        amount: paidAmount,
        method,
        reference: refundRef,
        evidence_note:
          'Devolución / contracargo simulado en Pasarela Sandbox (Modo Prueba, sin movimiento bancario real)',
        external_event_id: eventId,
        is_test_mode: true,
        created_by_email: 'sandbox-pasarela@resigest360.test',
      },
    ]);

    if (insErr) {
      return NextResponse.json(
        { error: `No se pudo registrar la devolución simulada: ${insErr.message}` },
        { status: 500 }
      );
    }

    const { data: allPayments } = await admin
      .from('carrier_invoice_payments')
      .select('entry_type, amount')
      .eq('invoice_id', invoice.id)
      .eq('company_id', link.company_id);

    const derived = deriveCollectionStatus({
      invoiceStatus: invoice.invoice_status,
      totalAmount: Number(invoice.total_amount),
      payments: (allPayments || []) as Array<Pick<CarrierInvoicePayment, 'entry_type' | 'amount'>>,
      dueDate: invoice.due_date,
      todayIso,
    });

    const { data: updatedInv } = await admin
      .from('carrier_invoices')
      .update({
        paid_amount: derived.paidAmount,
        pending_amount: derived.pendingAmount,
        collection_status: derived.collectionStatus,
        updated_at: now,
      })
      .eq('id', invoice.id)
      .eq('company_id', link.company_id)
      .select()
      .single();

    const { data: updatedLink } = await admin
      .from('carrier_payment_links')
      .update({
        status: 'reembolsado',
        last_error: null,
        updated_at: now,
      })
      .eq('id', link.id)
      .select()
      .single();

    return NextResponse.json(
      {
        summary: buildPublicSummary(updatedLink || link, updatedInv || invoice),
        message: `Devolución de prueba (${paidAmount.toFixed(2)} €) registrada y saldo revertido.`,
      },
      { status: 200 }
    );
  }

  // Cobro total o parcial en Modo Prueba
  const currentPending = roundCurrency(Number(invoice.pending_amount) || 0);
  if (currentPending <= 0) {
    return NextResponse.json(
      { error: 'Esta factura ya figura completamente cobrada.' },
      { status: 400 }
    );
  }

  const targetAmount =
    action === 'simular_cobro_parcial'
      ? roundCurrency(
          body.partialAmount !== undefined && Number(body.partialAmount) > 0
            ? Number(body.partialAmount)
            : Math.max(0.01, roundCurrency(Math.min(Number(link.amount), currentPending) / 2))
        )
      : roundCurrency(Math.min(Number(link.amount), currentPending));

  if (targetAmount <= 0 || targetAmount > currentPending + 0.01) {
    return NextResponse.json(
      {
        error: `El importe simulado (${targetAmount.toFixed(2)} €) debe ser positivo y no superar el pendiente (${currentPending.toFixed(2)} €).`,
      },
      { status: 400 }
    );
  }

  const payRef = `SIM-PAY-${link.token.slice(-8).toUpperCase()}`;
  const { error: payErr } = await admin.from('carrier_invoice_payments').insert([
    {
      invoice_id: invoice.id,
      user_id: link.user_id,
      company_id: link.company_id,
      entry_type: 'cobro',
      payment_date: todayIso,
      amount: targetAmount,
      method,
      reference: payRef,
      evidence_note:
        'Cobro conciliado automáticamente vía Pasarela Sandbox (Modo Prueba · Cero cargo real · Sin custodia PSD2)',
      external_event_id: eventId,
      is_test_mode: true,
      created_by_email: 'sandbox-pasarela@resigest360.test',
    },
  ]);

  if (payErr) {
    return NextResponse.json(
      { error: `Error al registrar cobro de prueba: ${payErr.message}` },
      { status: 500 }
    );
  }

  const { data: allPayments } = await admin
    .from('carrier_invoice_payments')
    .select('entry_type, amount')
    .eq('invoice_id', invoice.id)
    .eq('company_id', link.company_id);

  const derived = deriveCollectionStatus({
    invoiceStatus: invoice.invoice_status,
    totalAmount: Number(invoice.total_amount),
    payments: (allPayments || []) as Array<Pick<CarrierInvoicePayment, 'entry_type' | 'amount'>>,
    dueDate: invoice.due_date,
    todayIso,
  });

  const { data: updatedInv } = await admin
    .from('carrier_invoices')
    .update({
      paid_amount: derived.paidAmount,
      pending_amount: derived.pendingAmount,
      collection_status: derived.collectionStatus,
      updated_at: now,
    })
    .eq('id', invoice.id)
    .eq('company_id', link.company_id)
    .select()
    .single();

  const nextLinkStatus: PaymentLinkStatus =
    derived.pendingAmount <= 0.005 ? 'completado' : 'activo';

  const { data: updatedLink } = await admin
    .from('carrier_payment_links')
    .update({
      status: nextLinkStatus,
      amount: derived.pendingAmount > 0 ? derived.pendingAmount : link.amount,
      last_error: null,
      updated_at: now,
    })
    .eq('id', link.id)
    .select()
    .single();

  return NextResponse.json(
    {
      summary: buildPublicSummary(updatedLink || link, updatedInv || invoice),
      message: `Cobro de prueba por ${targetAmount.toFixed(2)} € conciliado automáticamente (sin cargo bancario real).`,
    },
    { status: 200 }
  );
}
