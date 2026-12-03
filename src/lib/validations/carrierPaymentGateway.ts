// ==============================================================================
// RESIGEST 360 - VALIDADOR Y PROTOCOLO DE PASARELA DE PAGO FASE 2C (MODO PRUEBA)
// Garantías:
//   1. Bloqueo estricto de claves productivas (sk_live_ / rk_live_ / livemode).
//   2. Sin custodia de fondos (PSD2): soporta Stripe Connect Direct Charges (acct_...).
//   3. PCI-DSS: cero tarjetas ni IBAN almacenados; pago en pasarela alojada.
//   4. Verificación criptográfica HMAC-SHA256 constante (Stripe-Signature).
// ==============================================================================

import crypto from 'crypto';
import { roundCurrency } from '@/lib/validations/carrierBilling';
import type { CarrierInvoice, PaymentLinkProvider } from '@/types/carrierBilling';

export const STRIPE_ACCOUNT_ID_REGEX = /^acct_[A-Za-z0-9]{4,64}$/;
export const SAFE_PAYMENT_TOKEN_REGEX = /^pay_test_[a-f0-9]{24,64}$/;

export interface ResolvedGatewayMode {
  provider: PaymentLinkProvider;
  secretKey: string | null;
  stripeAccountId: string | null;
}

/**
 * Garantiza que en Fase 2C nunca se ejecuten cargos reales (Comprobación #7 del Anexo).
 * Si no hay STRIPE_SECRET_KEY o se fuerza sandbox, cae limpiamente al Simulador Sandbox integrado.
 */
export function assertTestOnlyStripeConfig(options: {
  secretKey?: string | null;
  stripeAccountId?: string | null;
  forceSandbox?: boolean;
}): ResolvedGatewayMode {
  const rawKey = (options.secretKey || '').trim();
  const rawAccount = (options.stripeAccountId || '').trim();

  if (rawKey.startsWith('sk_live_') || rawKey.startsWith('rk_live_')) {
    throw new Error(
      'Seguridad Fase 2C: Las claves reales de Stripe (sk_live / rk_live) están bloqueadas. Utiliza exclusivamente claves de prueba (sk_test_...) o el Simulador Sandbox.'
    );
  }

  let validatedAccountId: string | null = null;
  if (rawAccount && !rawAccount.includes('•')) {
    if (!STRIPE_ACCOUNT_ID_REGEX.test(rawAccount)) {
      throw new Error(
        'El ID de cuenta conectada Stripe debe tener formato válido (ej. acct_1Pxyz...).'
      );
    }
    validatedAccountId = rawAccount;
  }

  if (options.forceSandbox || !rawKey) {
    return {
      provider: 'sandbox_simulado',
      secretKey: null,
      stripeAccountId: validatedAccountId,
    };
  }

  if (!rawKey.startsWith('sk_test_') && !rawKey.startsWith('rk_test_')) {
    throw new Error(
      'Formato de STRIPE_SECRET_KEY inválido. En entorno de pruebas debe comenzar por sk_test_ o rk_test_.'
    );
  }

  return {
    provider: 'stripe_test',
    secretKey: rawKey,
    stripeAccountId: validatedAccountId,
  };
}

/**
 * Valida que una factura pueda generar un enlace de cobro en Modo Prueba y devuelve el importe normalizado.
 */
export function validatePaymentLinkEligibility(
  invoice: Pick<
    CarrierInvoice,
    | 'invoice_number'
    | 'invoice_status'
    | 'invoice_type'
    | 'pending_amount'
    | 'total_amount'
    | 'is_test_mode'
  >,
  requestedAmount?: number
): number {
  if (invoice.invoice_status !== 'emitida') {
    throw new Error(
      'Solo se pueden generar enlaces de pago para facturas emitidas tras revisión humana.'
    );
  }
  if (invoice.invoice_type === 'rectificativa') {
    throw new Error(
      'Las facturas rectificativas ajustan la factura original y no admiten enlaces de cobro.'
    );
  }
  if (!invoice.is_test_mode) {
    throw new Error(
      'Seguridad Fase 2C: Solo se permiten enlaces de pago sobre facturas marcadas en Modo Prueba.'
    );
  }

  const pending = roundCurrency(Number(invoice.pending_amount) || 0);
  if (pending <= 0) {
    throw new Error(
      `La factura ${invoice.invoice_number} no tiene saldo pendiente de cobro (${pending.toFixed(2)} €).`
    );
  }

  const amount =
    requestedAmount !== undefined ? roundCurrency(Number(requestedAmount)) : pending;

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('El importe del enlace de pago debe ser mayor que 0,00 €.');
  }
  if (amount > pending + 0.01) {
    throw new Error(
      `El importe solicitado (${amount.toFixed(2)} €) supera el saldo pendiente de la factura (${pending.toFixed(2)} €).`
    );
  }

  return amount;
}

/**
 * Genera un token URL-safe para enlaces de cobro de prueba.
 */
export function generatePaymentLinkToken(): string {
  return `pay_test_${crypto.randomBytes(16).toString('hex')}`;
}

/**
 * Construye los parámetros form-urlencoded para crear una sesión alojada en Stripe Checkout (API v1).
 */
export function buildStripeCheckoutParams(params: {
  invoiceId: number;
  companyId: number;
  invoiceNumber: string;
  issuerName: string;
  payerEmail?: string | null;
  amount: number;
  token: string;
  successUrl: string;
  cancelUrl: string;
}): URLSearchParams {
  const unitAmountCents = Math.round(roundCurrency(params.amount) * 100);
  const body = new URLSearchParams();
  body.set('mode', 'payment');
  body.set('payment_method_types[0]', 'card');
  body.set('line_items[0][quantity]', '1');
  body.set('line_items[0][price_data][currency]', 'eur');
  body.set('line_items[0][price_data][unit_amount]', String(unitAmountCents));
  body.set(
    'line_items[0][price_data][product_data][name]',
    `Factura transporte ${params.invoiceNumber} (PRUEBA)`
  );
  body.set(
    'line_items[0][price_data][product_data][description]',
    `Emisor: ${params.issuerName} · Entorno de pruebas sin cargo real`
  );
  body.set('client_reference_id', params.token);
  body.set('success_url', params.successUrl);
  body.set('cancel_url', params.cancelUrl);
  body.set('metadata[invoice_id]', String(params.invoiceId));
  body.set('metadata[company_id]', String(params.companyId));
  body.set('metadata[payment_link_token]', params.token);
  body.set('metadata[is_test_mode]', 'true');

  if (params.payerEmail && params.payerEmail.includes('@')) {
    body.set('customer_email', params.payerEmail.trim());
  }

  return body;
}

/**
 * Verifica la cabecera oficial `Stripe-Signature` (`t=...,v1=...`) con tolerancia anti-replay
 * y comparación en tiempo constante (`timingSafeEqual`).
 */
export function verifyStripeWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null | undefined;
  webhookSecret: string | null | undefined;
  toleranceSeconds?: number;
  nowUnixSeconds?: number;
}): boolean {
  const secret = (params.webhookSecret || '').trim();
  const header = (params.signatureHeader || '').trim();
  if (!secret || !header) {
    return false;
  }

  let timestamp = 0;
  const signatures: string[] = [];

  for (const part of header.split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 't' && v) {
      timestamp = Number(v);
    } else if (k === 'v1' && v && /^[a-f0-9]{64}$/i.test(v)) {
      signatures.push(v.toLowerCase());
    }
  }

  if (!Number.isFinite(timestamp) || timestamp <= 0 || signatures.length === 0) {
    return false;
  }

  const tolerance = params.toleranceSeconds ?? 300;
  const nowSec = params.nowUnixSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestamp) > tolerance) {
    return false;
  }

  const signedPayload = `${timestamp}.${params.rawBody}`;
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(signedPayload, 'utf8')
    .digest('hex')
    .toLowerCase();
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  return signatures.some((sig) => {
    const candidateBuf = Buffer.from(sig, 'hex');
    if (candidateBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(candidateBuf, expectedBuf);
  });
}
