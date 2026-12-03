import crypto from 'crypto';
import { NextRequest } from 'next/server';

const mockServerSupabase = {
  auth: {
    getUser: jest.fn(),
  },
  from: jest.fn(),
};

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(async () => mockServerSupabase),
}));

const mockResolveTenantContext = jest.fn();
jest.mock('@/services/tenantContextService', () => ({
  getActiveCompanyCookie: jest.fn(() => 10),
  resolveTenantContext: (...args: any[]) => mockResolveTenantContext(...args),
}));

const mockAdminSupabase = {
  from: jest.fn(),
};

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => mockAdminSupabase),
}));

jest.mock('@/lib/rateLimit', () => ({
  clientIp: jest.fn(() => '127.0.0.1'),
  rateLimit: jest.fn(() => true),
}));

import { POST as createPaymentLinkPOST } from '../carrier-billing/payment-link/route';
import { GET as publicPayGET, POST as publicPayPOST } from '../public/pay-invoice/route';
import { POST as stripeWebhookPOST } from '../public/stripe-webhook/route';

function makeChain(resolvedData: any, error: any = null) {
  const chain: any = {
    select: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: resolvedData, error }),
    single: jest.fn().mockResolvedValue({ data: resolvedData, error }),
    then: (resolve: any) => Promise.resolve({ data: resolvedData, error }).then(resolve),
  };
  return chain;
}

describe('Phase 2C Payment Gateway API Routes', () => {
  const origEnv = { ...process.env };
  const origFetch = global.fetch;
  const validToken = 'pay_test_0123456789abcdef0123456789abcdef';

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...origEnv,
      NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'srv_role_test',
      STRIPE_WEBHOOK_SECRET: 'whsec_test_abc',
    };
    delete process.env.STRIPE_SECRET_KEY;
    global.fetch = jest.fn();

    mockServerSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'u-1', email: 'admin@trans.es' } },
      error: null,
    });

    mockResolveTenantContext.mockResolvedValue({
      activeCompanyId: 10,
      activeCompany: { id: 10, stripe_account_id: 'acct_1PxyzTest' },
      perfilOperativo: 'transportista',
      modulosActivos: ['facturacion_transporte'],
      membershipRole: 'owner',
      isPlatformAdmin: false,
    });
  });

  afterAll(() => {
    process.env = origEnv;
    global.fetch = origFetch;
  });

  describe('POST /api/carrier-billing/payment-link', () => {
    it('rechaza sin sesión (401), sin permisos de cobro (403) o factura inexistente (404)', async () => {
      mockServerSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
      const r401 = await createPaymentLinkPOST(
        new NextRequest('https://app.test/api/carrier-billing/payment-link', {
          method: 'POST',
          body: JSON.stringify({ invoice_id: 1 }),
        })
      );
      expect(r401.status).toBe(401);

      mockResolveTenantContext.mockResolvedValueOnce({
        activeCompanyId: 10,
        activeCompany: { id: 10 },
        perfilOperativo: 'transportista',
        activeModules: ['facturacion_transporte'],
        membershipRole: 'lectura',
        isPlatformAdmin: false,
      });
      const r403 = await createPaymentLinkPOST(
        new NextRequest('https://app.test/api/carrier-billing/payment-link', {
          method: 'POST',
          body: JSON.stringify({ invoice_id: 1 }),
        })
      );
      expect(r403.status).toBe(403);

      mockServerSupabase.from.mockReturnValueOnce(makeChain(null));
      const r404 = await createPaymentLinkPOST(
        new NextRequest('https://app.test/api/carrier-billing/payment-link', {
          method: 'POST',
          body: JSON.stringify({ invoice_id: 999 }),
        })
      );
      expect(r404.status).toBe(404);
    });

    it('soporta idempotencia, genera enlace Sandbox sin clave y sesión Stripe Test con Stripe-Account sin custodia', async () => {
      // 1. Idempotency hit
      mockServerSupabase.from.mockReturnValueOnce(
        makeChain({ id: 11, token: validToken, provider: 'sandbox_simulado' })
      );
      const rIdemp = await createPaymentLinkPOST(
        new NextRequest('https://app.test/api/carrier-billing/payment-link', {
          method: 'POST',
          body: JSON.stringify({ invoice_id: 50, idempotency_key: 'idem-1' }),
        })
      );
      expect(rIdemp.status).toBe(200);

      const baseInv = {
        id: 50,
        company_id: 10,
        invoice_number: 'F-2026-00050',
        invoice_status: 'emitida',
        invoice_type: 'individual',
        issuer_name: 'Transportes Sur',
        pending_amount: 150,
        total_amount: 150,
        is_test_mode: true,
      };

      // 2. Sandbox link (sin STRIPE_SECRET_KEY)
      mockServerSupabase.from
        .mockReturnValueOnce(makeChain(baseInv))
        .mockReturnValueOnce(
          makeChain({ id: 12, provider: 'sandbox_simulado', checkout_url: 'https://app.test/public/pay-invoice/x' })
        );
      const rSim = await createPaymentLinkPOST(
        new NextRequest('https://app.test/api/carrier-billing/payment-link', {
          method: 'POST',
          body: JSON.stringify({ invoice_id: 50 }),
        })
      );
      expect(rSim.status).toBe(201);

      // 3. Bloqueo de sk_live_
      process.env.STRIPE_SECRET_KEY = 'sk_live_forbidden';
      mockServerSupabase.from.mockReturnValueOnce(makeChain(baseInv));
      const rLive = await createPaymentLinkPOST(
        new NextRequest('https://app.test/api/carrier-billing/payment-link', {
          method: 'POST',
          body: JSON.stringify({ invoice_id: 50 }),
        })
      );
      expect(rLive.status).toBe(400);

      // 4. Stripe Checkout Test con cabecera Stripe-Account
      process.env.STRIPE_SECRET_KEY = 'sk_test_valid123';
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'cs_test_123',
          url: 'https://checkout.stripe.com/c/pay/cs_test_123',
          livemode: false,
        }),
      });
      mockServerSupabase.from
        .mockReturnValueOnce(makeChain(baseInv))
        .mockReturnValueOnce(makeChain({ id: 13, provider: 'stripe_test', provider_session_id: 'cs_test_123' }));

      const rStripe = await createPaymentLinkPOST(
        new NextRequest('https://app.test/api/carrier-billing/payment-link', {
          method: 'POST',
          body: JSON.stringify({ invoice_id: 50, amount: 100 }),
        })
      );
      expect(rStripe.status).toBe(201);
      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.stripe.com/v1/checkout/sessions',
        expect.objectContaining({
          headers: expect.objectContaining({ 'Stripe-Account': 'acct_1PxyzTest' }),
        })
      );
    });
  });

  describe('GET & POST /api/public/pay-invoice (Sandbox)', () => {
    const linkRow = {
      id: 20,
      user_id: 'u-1',
      company_id: 10,
      invoice_id: 50,
      token: validToken,
      provider: 'sandbox_simulado',
      amount: 100,
      currency: 'EUR',
      status: 'activo',
      is_test_mode: true,
    };
    const invRow = {
      id: 50,
      company_id: 10,
      invoice_number: 'F-2026-00050',
      invoice_status: 'emitida',
      issue_date: '2026-12-01',
      due_date: '2026-12-31',
      issuer_name: 'Trans SL',
      issuer_nif: 'B11111111',
      payer_name: 'Cliente SL',
      payer_nif: 'B22222222',
      total_amount: 100,
      paid_amount: 0,
      pending_amount: 100,
      collection_status: 'pendiente',
    };

    it('GET devuelve resumen sanitizado y rechaza tokens inválidos', async () => {
      const bad = await publicPayGET(new NextRequest('https://app.test/api/public/pay-invoice?token=bad'));
      expect(bad.status).toBe(400);

      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(invRow));
      const ok = await publicPayGET(
        new NextRequest(`https://app.test/api/public/pay-invoice?token=${validToken}`)
      );
      expect(ok.status).toBe(200);
      const data = await ok.json();
      expect(data.invoice.invoice_number).toBe('F-2026-00050');
    });

    it('POST simula fallo (sin tocar saldo), cobro total, idempotencia y devolución trazable', async () => {
      // 1. Fallo simulado -> no toca paid_amount
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(invRow))
        .mockReturnValueOnce(makeChain(null)) // idempotency check
        .mockReturnValueOnce(makeChain({ ...linkRow, status: 'fallido', last_error: 'Denegada' }));

      const rFail = await publicPayPOST(
        new NextRequest('https://app.test/api/public/pay-invoice', {
          method: 'POST',
          body: JSON.stringify({ token: validToken, action: 'simular_fallo', eventId: 'ev-fail' }),
        })
      );
      expect(rFail.status).toBe(200);
      const failBody = await rFail.json();
      expect(failBody.summary.status).toBe('fallido');
      expect(failBody.summary.invoice.pending_amount).toBe(100);

      // 2. Cobro total
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(invRow))
        .mockReturnValueOnce(makeChain(null)) // idempotency check
        .mockReturnValueOnce(makeChain(null)) // insert payment
        .mockReturnValueOnce(makeChain([{ entry_type: 'cobro', amount: 100 }])) // all payments
        .mockReturnValueOnce(
          makeChain({ ...invRow, paid_amount: 100, pending_amount: 0, collection_status: 'cobrada' })
        )
        .mockReturnValueOnce(makeChain({ ...linkRow, status: 'completado' }));

      const rPay = await publicPayPOST(
        new NextRequest('https://app.test/api/public/pay-invoice', {
          method: 'POST',
          body: JSON.stringify({ token: validToken, action: 'simular_cobro_total', eventId: 'ev-pay' }),
        })
      );
      expect(rPay.status).toBe(200);
      const payBody = await rPay.json();
      expect(payBody.summary.invoice.collection_status).toBe('cobrada');

      // 3. Reintento idempotente del mismo eventId
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(invRow))
        .mockReturnValueOnce(makeChain({ id: 500 }));
      const rIdemp = await publicPayPOST(
        new NextRequest('https://app.test/api/public/pay-invoice', {
          method: 'POST',
          body: JSON.stringify({ token: validToken, action: 'simular_cobro_total', eventId: 'ev-pay' }),
        })
      );
      expect((await rIdemp.json()).idempotent).toBe(true);

      // 4. Devolución sobre factura cobrada
      const paidInv = { ...invRow, paid_amount: 100, pending_amount: 0, collection_status: 'cobrada' };
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain({ ...linkRow, status: 'completado' }))
        .mockReturnValueOnce(makeChain(paidInv))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(
          makeChain([
            { entry_type: 'cobro', amount: 100 },
            { entry_type: 'devolucion', amount: 100 },
          ])
        )
        .mockReturnValueOnce(
          makeChain({ ...invRow, paid_amount: 0, pending_amount: 100, collection_status: 'devuelta' })
        )
        .mockReturnValueOnce(makeChain({ ...linkRow, status: 'reembolsado' }));

      const rRef = await publicPayPOST(
        new NextRequest('https://app.test/api/public/pay-invoice', {
          method: 'POST',
          body: JSON.stringify({ token: validToken, action: 'simular_devolucion', eventId: 'ev-rev' }),
        })
      );
      expect(rRef.status).toBe(200);
      expect((await rRef.json()).summary.invoice.collection_status).toBe('devuelta');
    });
  });

  describe('POST /api/public/stripe-webhook', () => {
    function buildSignedRequest(payloadObj: any) {
      const raw = JSON.stringify(payloadObj);
      const ts = Math.floor(Date.now() / 1000);
      const sig = crypto
        .createHmac('sha256', 'whsec_test_abc')
        .update(`${ts}.${raw}`, 'utf8')
        .digest('hex');
      return new NextRequest('https://app.test/api/public/stripe-webhook', {
        method: 'POST',
        headers: { 'stripe-signature': `t=${ts},v1=${sig}` },
        body: raw,
      });
    }

    it('verifica firma HMAC, bloquea livemode=true y concilia cobro, fallo y reembolso con idempotencia', async () => {
      // 1. Firma inválida -> 401
      const r401 = await stripeWebhookPOST(
        new NextRequest('https://app.test/api/public/stripe-webhook', {
          method: 'POST',
          headers: { 'stripe-signature': 't=1,v1=bad' },
          body: '{}',
        })
      );
      expect(r401.status).toBe(401);

      // 2. livemode=true -> 400
      const rLive = await stripeWebhookPOST(
        buildSignedRequest({ id: 'evt_live', type: 'checkout.session.completed', livemode: true })
      );
      expect(rLive.status).toBe(400);

      const linkRow = { id: 30, user_id: 'u-1', company_id: 10, invoice_id: 50, amount: 121 };
      const invRow = {
        id: 50,
        company_id: 10,
        invoice_status: 'emitida',
        total_amount: 121,
        due_date: '2026-12-31',
      };

      // 3. checkout.session.completed -> concilia cobro
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow)) // find link
        .mockReturnValueOnce(makeChain(null)) // duplicate check
        .mockReturnValueOnce(makeChain(invRow)) // fetch invoice
        .mockReturnValueOnce(makeChain(null)) // insert payment
        .mockReturnValueOnce(makeChain([{ entry_type: 'cobro', amount: 121 }])) // all payments
        .mockReturnValueOnce(makeChain(null)) // update invoice
        .mockReturnValueOnce(makeChain(null)); // update link

      const rCompleted = await stripeWebhookPOST(
        buildSignedRequest({
          id: 'evt_test_ok',
          type: 'checkout.session.completed',
          livemode: false,
          data: {
            object: {
              id: 'cs_test_1',
              amount_total: 12100,
              metadata: { payment_link_token: validToken },
            },
          },
        })
      );
      expect(rCompleted.status).toBe(200);
      expect((await rCompleted.json()).reconciled).toBe('cobro');

      // 4. payment_intent.payment_failed -> marca fallido sin cobro
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null));

      const rFailed = await stripeWebhookPOST(
        buildSignedRequest({
          id: 'evt_test_fail',
          type: 'payment_intent.payment_failed',
          livemode: false,
          data: {
            object: {
              id: 'pi_test_1',
              metadata: { payment_link_token: validToken },
              last_payment_error: { message: 'Card declined' },
            },
          },
        })
      );
      expect((await rFailed.json()).status).toBe('fallido');

      // 5. charge.refunded -> registra devolucion
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(invRow))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(
          makeChain([
            { entry_type: 'cobro', amount: 121 },
            { entry_type: 'devolucion', amount: 121 },
          ])
        )
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null));

      const rRefund = await stripeWebhookPOST(
        buildSignedRequest({
          id: 'evt_test_ref',
          type: 'charge.refunded',
          livemode: false,
          data: {
            object: {
              id: 'ch_test_1',
              amount_refunded: 12100,
              metadata: { payment_link_token: validToken },
            },
          },
        })
      );
      expect((await rRefund.json()).reconciled).toBe('devolucion');
    });
  });
});
