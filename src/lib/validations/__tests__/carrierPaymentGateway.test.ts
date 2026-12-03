import crypto from 'crypto';
import {
  SAFE_PAYMENT_TOKEN_REGEX,
  assertTestOnlyStripeConfig,
  buildStripeCheckoutParams,
  generatePaymentLinkToken,
  validatePaymentLinkEligibility,
  verifyStripeWebhookSignature,
} from '../carrierPaymentGateway';

describe('carrierPaymentGateway validations & Stripe Test protocol (Fase 2C)', () => {
  describe('assertTestOnlyStripeConfig', () => {
    it('bloquea claves productivas sk_live_ y rk_live_', () => {
      expect(() => assertTestOnlyStripeConfig({ secretKey: 'sk_live_123456' })).toThrow('bloqueadas');
      expect(() => assertTestOnlyStripeConfig({ secretKey: 'rk_live_123456' })).toThrow('bloqueadas');
    });

    it('rechaza formato inválido de clave o de stripe_account_id', () => {
      expect(() => assertTestOnlyStripeConfig({ secretKey: 'invalid_key' })).toThrow('sk_test_');
      expect(() =>
        assertTestOnlyStripeConfig({ secretKey: 'sk_test_123', stripeAccountId: 'bad_id' })
      ).toThrow('acct_');
    });

    it('ignora stripe_account_id enmascarado y cae a sandbox_simulado sin clave o con forceSandbox', () => {
      const fallback = assertTestOnlyStripeConfig({
        secretKey: '',
        stripeAccountId: 'acct_••••1234',
      });
      expect(fallback).toEqual({
        provider: 'sandbox_simulado',
        secretKey: null,
        stripeAccountId: null,
      });

      const forced = assertTestOnlyStripeConfig({
        secretKey: 'sk_test_abc123',
        stripeAccountId: 'acct_1PxyzTest',
        forceSandbox: true,
      });
      expect(forced).toEqual({
        provider: 'sandbox_simulado',
        secretKey: null,
        stripeAccountId: 'acct_1PxyzTest',
      });
    });

    it('resuelve stripe_test con sk_test_ o rk_test_ y cuenta conectada válida', () => {
      const ok = assertTestOnlyStripeConfig({
        secretKey: 'sk_test_999',
        stripeAccountId: 'acct_1Pxyz999',
      });
      expect(ok).toEqual({
        provider: 'stripe_test',
        secretKey: 'sk_test_999',
        stripeAccountId: 'acct_1Pxyz999',
      });

      const rk = assertTestOnlyStripeConfig({ secretKey: 'rk_test_888' });
      expect(rk.provider).toBe('stripe_test');
    });
  });

  describe('validatePaymentLinkEligibility', () => {
    const baseInvoice = {
      invoice_number: 'F-2026-00010',
      invoice_status: 'emitida' as const,
      invoice_type: 'individual' as const,
      pending_amount: 250.5,
      total_amount: 250.5,
      is_test_mode: true,
    };

    it('valida estado emitida, no rectificativa, modo prueba y rangos de importe', () => {
      expect(() =>
        validatePaymentLinkEligibility({ ...baseInvoice, invoice_status: 'borrador' })
      ).toThrow('emitidas');

      expect(() =>
        validatePaymentLinkEligibility({ ...baseInvoice, invoice_type: 'rectificativa' })
      ).toThrow('rectificativas');

      expect(() =>
        validatePaymentLinkEligibility({ ...baseInvoice, is_test_mode: false })
      ).toThrow('Modo Prueba');

      expect(() =>
        validatePaymentLinkEligibility({ ...baseInvoice, pending_amount: 0 })
      ).toThrow('saldo pendiente');

      expect(() => validatePaymentLinkEligibility(baseInvoice, 0)).toThrow('mayor que 0,00');
      expect(() => validatePaymentLinkEligibility(baseInvoice, 300)).toThrow('supera el saldo');
    });

    it('devuelve pendiente por defecto o importe parcial redondeado', () => {
      expect(validatePaymentLinkEligibility(baseInvoice)).toBe(250.5);
      expect(validatePaymentLinkEligibility(baseInvoice, 100.126)).toBe(100.13);
    });
  });

  describe('generatePaymentLinkToken & buildStripeCheckoutParams', () => {
    it('genera tokens válidos y construye parámetros Stripe Checkout en céntimos', () => {
      const token = generatePaymentLinkToken();
      expect(SAFE_PAYMENT_TOKEN_REGEX.test(token)).toBe(true);

      const params = buildStripeCheckoutParams({
        invoiceId: 12,
        companyId: 5,
        invoiceNumber: 'F-2026-00012',
        issuerName: 'Transportes Sur SL',
        payerEmail: 'pagos@cliente.es',
        amount: 121.5,
        token,
        successUrl: 'https://app.test/ok',
        cancelUrl: 'https://app.test/cancel',
      });

      expect(params.get('line_items[0][price_data][unit_amount]')).toBe('12150');
      expect(params.get('client_reference_id')).toBe(token);
      expect(params.get('customer_email')).toBe('pagos@cliente.es');
      expect(params.get('metadata[is_test_mode]')).toBe('true');

      const noEmail = buildStripeCheckoutParams({
        invoiceId: 12,
        companyId: 5,
        invoiceNumber: 'F-2026-00012',
        issuerName: 'Transportes Sur SL',
        payerEmail: 'invalido',
        amount: 50,
        token,
        successUrl: 'https://app.test/ok',
        cancelUrl: 'https://app.test/cancel',
      });
      expect(noEmail.get('customer_email')).toBeNull();
    });
  });

  describe('verifyStripeWebhookSignature', () => {
    const secret = 'whsec_test_secret_123';
    const rawBody = JSON.stringify({ id: 'evt_test_1', type: 'checkout.session.completed' });
    const nowUnix = 1796300000;

    function sign(ts: number, body: string, key = secret) {
      const hex = crypto
        .createHmac('sha256', key)
        .update(`${ts}.${body}`, 'utf8')
        .digest('hex');
      return `t=${ts},v1=${hex}`;
    }

    it('acepta firma HMAC válida dentro de tolerancia y rechaza manipulaciones o replay', () => {
      expect(
        verifyStripeWebhookSignature({
          rawBody,
          signatureHeader: sign(nowUnix - 30, rawBody),
          webhookSecret: secret,
          nowUnixSeconds: nowUnix,
        })
      ).toBe(true);

      // Replay fuera de ventana (>300s)
      expect(
        verifyStripeWebhookSignature({
          rawBody,
          signatureHeader: sign(nowUnix - 500, rawBody),
          webhookSecret: secret,
          nowUnixSeconds: nowUnix,
        })
      ).toBe(false);

      // Cuerpo manipulado
      expect(
        verifyStripeWebhookSignature({
          rawBody: `${rawBody} `,
          signatureHeader: sign(nowUnix, rawBody),
          webhookSecret: secret,
          nowUnixSeconds: nowUnix,
        })
      ).toBe(false);

      // Cabeceras vacías o malformadas
      expect(
        verifyStripeWebhookSignature({
          rawBody,
          signatureHeader: null,
          webhookSecret: secret,
        })
      ).toBe(false);
      expect(
        verifyStripeWebhookSignature({
          rawBody,
          signatureHeader: 't=abc,v1=nothex',
          webhookSecret: secret,
        })
      ).toBe(false);
    });
  });
});
