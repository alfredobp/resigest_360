import { type NextRequest, NextResponse } from 'next/server';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { deriveCollectionStatus, roundCurrency } from '@/lib/validations/carrierBilling';
import { verifyStripeWebhookSignature } from '@/lib/validations/carrierPaymentGateway';
import type { CarrierInvoicePayment } from '@/types/carrierBilling';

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

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signatureHeader = req.headers.get('stripe-signature');
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (
    !verifyStripeWebhookSignature({
      rawBody,
      signatureHeader,
      webhookSecret,
    })
  ) {
    return NextResponse.json(
      { error: 'Firma de webhook Stripe inválida o ausente.' },
      { status: 401 }
    );
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Payload JSON inválido.' }, { status: 400 });
  }

  if (event?.livemode === true) {
    return NextResponse.json(
      {
        error:
          'Seguridad Fase 2C: Los eventos productivos (livemode=true) están bloqueados en modo prueba.',
      },
      { status: 400 }
    );
  }

  const eventId = typeof event?.id === 'string' ? event.id : null;
  const eventType = typeof event?.type === 'string' ? event.type : '';
  const obj = event?.data?.object || {};

  if (!eventId || !eventType) {
    return NextResponse.json({ error: 'Evento Stripe incompleto.' }, { status: 400 });
  }

  const admin = getAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Cliente administrativo no disponible.' },
      { status: 503 }
    );
  }

  const token: string | null =
    obj?.metadata?.payment_link_token || obj?.client_reference_id || null;
  const sessionId: string | null = typeof obj?.id === 'string' ? obj.id : null;

  if (!token && !sessionId) {
    return NextResponse.json({ received: true, ignored: true }, { status: 200 });
  }

  const linkQuery = token
    ? admin.from('carrier_payment_links').select('*').eq('token', token)
    : admin.from('carrier_payment_links').select('*').eq('provider_session_id', sessionId as string);

  const { data: link } = await linkQuery.maybeSingle();
  if (!link) {
    return NextResponse.json({ received: true, unmatched: true }, { status: 200 });
  }

  // Idempotencia estricta por event.id de Stripe
  const { data: duplicate } = await admin
    .from('carrier_invoice_payments')
    .select('id')
    .eq('company_id', link.company_id)
    .eq('external_event_id', eventId)
    .maybeSingle();

  if (duplicate) {
    return NextResponse.json({ received: true, idempotent: true }, { status: 200 });
  }

  const now = new Date().toISOString();
  const todayIso = now.split('T')[0];

  if (
    eventType === 'checkout.session.async_payment_failed' ||
    eventType === 'payment_intent.payment_failed'
  ) {
    const errMessage =
      obj?.last_payment_error?.message ||
      'Intento de pago rechazado en Stripe Test. El saldo permanece pendiente.';
    await admin
      .from('carrier_payment_links')
      .update({
        status: 'fallido',
        last_error: errMessage,
        updated_at: now,
      })
      .eq('id', link.id);

    return NextResponse.json({ received: true, status: 'fallido' }, { status: 200 });
  }

  const { data: invoice } = await admin
    .from('carrier_invoices')
    .select('*')
    .eq('id', link.invoice_id)
    .eq('company_id', link.company_id)
    .maybeSingle();

  if (!invoice) {
    return NextResponse.json({ error: 'Factura asociada no encontrada.' }, { status: 404 });
  }

  if (
    eventType === 'checkout.session.completed' ||
    eventType === 'checkout.session.async_payment_succeeded'
  ) {
    const amountCents = Number(obj.amount_total ?? 0);
    const paidEuros =
      amountCents > 0 ? roundCurrency(amountCents / 100) : roundCurrency(Number(link.amount));

    await admin.from('carrier_invoice_payments').insert([
      {
        invoice_id: invoice.id,
        user_id: link.user_id,
        company_id: link.company_id,
        entry_type: 'cobro',
        payment_date: todayIso,
        amount: paidEuros,
        method: 'tarjeta_externa',
        reference: obj.payment_intent || obj.id || eventId,
        evidence_note: `Conciliación automática Stripe Test (${eventId}) · Sin cargo real`,
        external_event_id: eventId,
        is_test_mode: true,
        created_by_email: 'stripe-test-webhook@resigest360.test',
      },
    ]);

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

    await admin
      .from('carrier_invoices')
      .update({
        paid_amount: derived.paidAmount,
        pending_amount: derived.pendingAmount,
        collection_status: derived.collectionStatus,
        updated_at: now,
      })
      .eq('id', invoice.id)
      .eq('company_id', link.company_id);

    await admin
      .from('carrier_payment_links')
      .update({
        status: derived.pendingAmount <= 0.005 ? 'completado' : 'activo',
        last_error: null,
        updated_at: now,
      })
      .eq('id', link.id);

    return NextResponse.json({ received: true, reconciled: 'cobro' }, { status: 200 });
  }

  if (eventType === 'charge.refunded') {
    const refundedCents = Number(obj.amount_refunded ?? 0);
    const refundEuros =
      refundedCents > 0 ? roundCurrency(refundedCents / 100) : roundCurrency(Number(link.amount));

    await admin.from('carrier_invoice_payments').insert([
      {
        invoice_id: invoice.id,
        user_id: link.user_id,
        company_id: link.company_id,
        entry_type: 'devolucion',
        payment_date: todayIso,
        amount: refundEuros,
        method: 'tarjeta_externa',
        reference: obj.id || eventId,
        evidence_note: `Devolución conciliada vía Stripe Test (${eventId}) · Sin cargo real`,
        external_event_id: eventId,
        is_test_mode: true,
        created_by_email: 'stripe-test-webhook@resigest360.test',
      },
    ]);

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

    await admin
      .from('carrier_invoices')
      .update({
        paid_amount: derived.paidAmount,
        pending_amount: derived.pendingAmount,
        collection_status: derived.collectionStatus,
        updated_at: now,
      })
      .eq('id', invoice.id)
      .eq('company_id', link.company_id);

    await admin
      .from('carrier_payment_links')
      .update({
        status: 'reembolsado',
        updated_at: now,
      })
      .eq('id', link.id);

    return NextResponse.json({ received: true, reconciled: 'devolucion' }, { status: 200 });
  }

  return NextResponse.json({ received: true, ignored: true }, { status: 200 });
}
