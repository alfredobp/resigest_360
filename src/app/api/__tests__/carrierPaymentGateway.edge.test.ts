import crypto from 'crypto';
import { NextRequest } from 'next/server';

const mockServerSupabase = {
  auth: { getUser: jest.fn() },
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

const mockAdminSupabase = { from: jest.fn() };
const mockCreateAdmin = jest.fn(() => mockAdminSupabase);
jest.mock('@supabase/supabase-js', () => ({
  createClient: (...args: any[]) => (mockCreateAdmin as any)(...args),
}));

const mockRateLimit = jest.fn(() => true);
jest.mock('@/lib/rateLimit', () => ({
  clientIp: jest.fn(() => '127.0.0.1'),
  rateLimit: (...args: any[]) => (mockRateLimit as any)(...args),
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

const validToken = 'pay_test_0123456789abcdef0123456789abcdef';

const baseInv = {
  id: 50,
  company_id: 10,
  invoice_number: 'F-2026-00050',
  invoice_status: 'emitida',
  invoice_type: 'individual',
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
  is_test_mode: true,
};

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

function postLink(body: any) {
  return createPaymentLinkPOST(
    new NextRequest('https://app.test/api/carrier-billing/payment-link', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

function postPay(body: any) {
  return publicPayPOST(
    new NextRequest('https://app.test/api/public/pay-invoice', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

function signedWebhook(payload: any, rawOverride?: string) {
  const raw = rawOverride ?? JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', 'whsec_test_abc').update(`${ts}.${raw}`, 'utf8').digest('hex');
  return stripeWebhookPOST(
    new NextRequest('https://app.test/api/public/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': `t=${ts},v1=${sig}` },
      body: raw,
    })
  );
}

describe('Phase 2C Payment Gateway routes — edge cases', () => {
  const origEnv = { ...process.env };
  const origFetch = global.fetch;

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
    mockRateLimit.mockReturnValue(true);
    mockCreateAdmin.mockReturnValue(mockAdminSupabase);
    mockServerSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'u-1', email: 'admin@trans.es' } },
      error: null,
    });
    mockResolveTenantContext.mockResolvedValue({
      activeCompanyId: 10,
      activeCompany: { id: 10, stripe_account_id: null },
      perfilOperativo: 'transportista',
      activeModules: ['facturacion_transporte'],
      membershipRole: 'owner',
      isPlatformAdmin: false,
    });
  });

  afterAll(() => {
    process.env = origEnv;
    global.fetch = origFetch;
  });

  describe('POST /api/carrier-billing/payment-link', () => {
    it('valida contexto, cuerpo, id y elegibilidad de la factura', async () => {
      mockResolveTenantContext.mockResolvedValueOnce(null);
      expect((await postLink({ invoice_id: 1 })).status).toBe(403);

      expect((await postLink('not-json')).status).toBe(400);
      expect((await postLink({ invoice_id: 'abc' })).status).toBe(400);

      mockServerSupabase.from.mockReturnValueOnce(
        makeChain({ ...baseInv, invoice_status: 'borrador' })
      );
      expect((await postLink({ invoice_id: 50 })).status).toBe(400);
    });

    it('gestiona errores de Stripe, livemode, inserci\u00f3n y excepciones', async () => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_valid';

      // Stripe responde error sin JSON v\u00e1lido
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        json: async () => {
          throw new Error('bad json');
        },
      });
      mockServerSupabase.from.mockReturnValueOnce(makeChain(baseInv));
      expect((await postLink({ invoice_id: 50 })).status).toBe(502);

      // Stripe devuelve sesi\u00f3n livemode
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'cs_live', url: 'https://x', livemode: true }),
      });
      mockServerSupabase.from.mockReturnValueOnce(makeChain(baseInv));
      expect((await postLink({ invoice_id: 50 })).status).toBe(400);

      // Error de inserci\u00f3n en sandbox (forzado)
      mockServerSupabase.from
        .mockReturnValueOnce(makeChain(baseInv))
        .mockReturnValueOnce(makeChain(null, { message: 'insert fail' }));
      expect((await postLink({ invoice_id: 50, force_sandbox: true, amount: null })).status).toBe(500);

      // Excepci\u00f3n inesperada
      mockServerSupabase.auth.getUser.mockRejectedValueOnce(new Error('boom'));
      const rBoom = await postLink({ invoice_id: 50 });
      expect(rBoom.status).toBe(500);

      mockServerSupabase.auth.getUser.mockRejectedValueOnce({});
      expect((await postLink({ invoice_id: 50 })).status).toBe(500);
    });
  });

  describe('GET /api/public/pay-invoice', () => {
    const getReq = () =>
      publicPayGET(new NextRequest(`https://app.test/api/public/pay-invoice?token=${validToken}`));

    it('cubre rate limit, servidor sin configurar, enlace/factura inexistentes y caducidad', async () => {
      mockRateLimit.mockReturnValueOnce(false);
      expect((await getReq()).status).toBe(429);

      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      expect((await getReq()).status).toBe(503);
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'srv_role_test';

      mockAdminSupabase.from.mockReturnValueOnce(makeChain(null));
      expect((await getReq()).status).toBe(404);

      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(null));
      expect((await getReq()).status).toBe(404);

      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain({ ...linkRow, expires_at: '2020-01-01T00:00:00Z', currency: null }))
        .mockReturnValueOnce(makeChain(baseInv))
        .mockReturnValueOnce(makeChain(null));
      const expired = await getReq();
      expect((await expired.json()).status).toBe('expirado');
    });
  });

  describe('POST /api/public/pay-invoice', () => {
    it('valida rate limit, cuerpo, token, acci\u00f3n y configuraci\u00f3n', async () => {
      mockRateLimit.mockReturnValueOnce(false);
      expect((await postPay({ token: validToken, action: 'simular_fallo' })).status).toBe(429);

      expect((await postPay('nope')).status).toBe(400);
      expect((await postPay({ token: 'bad', action: 'simular_fallo' })).status).toBe(400);
      expect((await postPay({ token: validToken, action: 'hackear' })).status).toBe(400);

      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      expect((await postPay({ token: validToken, action: 'simular_fallo' })).status).toBe(503);
    });

    it('rechaza enlaces inexistentes, no sandbox, cancelados y facturas no disponibles', async () => {
      mockAdminSupabase.from.mockReturnValueOnce(makeChain(null));
      expect((await postPay({ token: validToken, action: 'simular_fallo' })).status).toBe(404);

      mockAdminSupabase.from.mockReturnValueOnce(makeChain({ ...linkRow, provider: 'stripe_test' }));
      expect((await postPay({ token: validToken, action: 'simular_fallo' })).status).toBe(400);

      mockAdminSupabase.from.mockReturnValueOnce(makeChain({ ...linkRow, status: 'cancelado' }));
      expect((await postPay({ token: validToken, action: 'simular_fallo' })).status).toBe(409);

      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(null));
      expect((await postPay({ token: validToken, action: 'simular_fallo' })).status).toBe(404);
    });

    it('cubre fallo sin eventId, devoluci\u00f3n sin cobro, errores de inserci\u00f3n y l\u00edmites de importe', async () => {
      // Fallo sin eventId y update devuelve null -> usa fallback
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(baseInv))
        .mockReturnValueOnce(makeChain(null));
      const rFail = await postPay({ token: validToken, action: 'simular_fallo' });
      expect((await rFail.json()).summary.status).toBe('fallido');

      // Devoluci\u00f3n sin cobro previo
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(baseInv));
      expect((await postPay({ token: validToken, action: 'simular_devolucion' })).status).toBe(400);

      // Devoluci\u00f3n con error de inserci\u00f3n
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain({ ...baseInv, paid_amount: 100 }))
        .mockReturnValueOnce(makeChain(null, { message: 'ins fail' }));
      expect(
        (await postPay({ token: validToken, action: 'simular_devolucion', method: 'domiciliacion' })).status
      ).toBe(500);

      // Factura ya cobrada
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain({ ...baseInv, pending_amount: 0 }));
      expect((await postPay({ token: validToken, action: 'simular_cobro_total' })).status).toBe(400);

      // Parcial superior al pendiente
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(baseInv));
      expect(
        (await postPay({ token: validToken, action: 'simular_cobro_parcial', partialAmount: 500 })).status
      ).toBe(400);

      // Error insertando cobro
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(baseInv))
        .mockReturnValueOnce(makeChain(null, { message: 'pay fail' }));
      expect((await postPay({ token: validToken, action: 'simular_cobro_total' })).status).toBe(500);

      // Parcial por defecto (mitad) con respuestas nulas -> estado activo
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(baseInv))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null));
      const rPartial = await postPay({ token: validToken, action: 'simular_cobro_parcial' });
      expect(rPartial.status).toBe(200);
      expect((await rPartial.json()).message).toContain('50.00');
    });
  });

  describe('POST /api/public/stripe-webhook', () => {
    it('cubre JSON inv\u00e1lido, evento incompleto, admin ausente y eventos sin referencia', async () => {
      expect((await signedWebhook(null, '{bad json')).status).toBe(400);
      expect((await signedWebhook({ livemode: false })).status).toBe(400);

      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      expect((await signedWebhook({ id: 'evt_1', type: 'x', livemode: false })).status).toBe(503);
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'srv_role_test';

      const rIgnored = await signedWebhook({ id: 'evt_2', type: 'x', livemode: false, data: { object: {} } });
      expect((await rIgnored.json()).ignored).toBe(true);
    });

    it('cubre enlace no encontrado por sesi\u00f3n, duplicados, factura ausente, evento desconocido y fallback de importes', async () => {
      const sessionEvent = (type: string, obj: any = {}) => ({
        id: `evt_${type}`,
        type,
        livemode: false,
        data: { object: { id: 'cs_test_sess', ...obj } },
      });

      // No coincide enlace
      mockAdminSupabase.from.mockReturnValueOnce(makeChain(null));
      expect((await (await signedWebhook(sessionEvent('checkout.session.completed'))).json()).unmatched).toBe(true);

      // Duplicado por event.id
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain({ id: 1 }));
      expect((await (await signedWebhook(sessionEvent('checkout.session.completed'))).json()).idempotent).toBe(true);

      // Fallo as\u00edncrono con mensaje por defecto
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null));
      expect(
        (await (await signedWebhook(sessionEvent('checkout.session.async_payment_failed'))).json()).status
      ).toBe('fallido');

      // Factura no encontrada
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null));
      expect((await signedWebhook(sessionEvent('checkout.session.completed'))).status).toBe(404);

      // Evento desconocido ignorado
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(baseInv));
      expect((await (await signedWebhook(sessionEvent('customer.created'))).json()).ignored).toBe(true);

      // async_payment_succeeded sin amount_total ni payment_intent -> fallback amount del enlace, parcial activo
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain({ ...linkRow, amount: 40 }))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(baseInv))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null));
      expect(
        (await (await signedWebhook(sessionEvent('checkout.session.async_payment_succeeded'))).json()).reconciled
      ).toBe('cobro');

      // Reembolso sin amount_refunded ni id -> fallback
      mockAdminSupabase.from
        .mockReturnValueOnce(makeChain(linkRow))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(baseInv))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null))
        .mockReturnValueOnce(makeChain(null));
      expect(
        (
          await (
            await signedWebhook({
              id: 'evt_ref_noid',
              type: 'charge.refunded',
              livemode: false,
              data: { object: { client_reference_id: validToken } },
            })
          ).json()
        ).reconciled
      ).toBe('devolucion');
    });
  });
});
