const mockSupabase = {
  auth: {
    getUser: jest.fn(),
  },
  from: jest.fn(),
};

jest.mock('@/lib/supabase/client', () => ({
  createClient: () => mockSupabase,
}));

const mockGetCookie = jest.fn();
jest.mock('@/services/tenantContextService', () => ({
  getActiveCompanyCookie: () => mockGetCookie(),
}));

import carrierPaymentGatewayService from '../carrierPaymentGatewayService';

function makeChain(resolvedData: any, error: any = null) {
  const chain: any = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: resolvedData, error }),
    single: jest.fn().mockResolvedValue({ data: resolvedData, error }),
    then: (resolve: any) => Promise.resolve({ data: resolvedData, error }).then(resolve),
  };
  return chain;
}

describe('carrierPaymentGatewayService (Fase 2C)', () => {
  const origFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'u-1', email: 'trans@test.es' } },
      error: null,
    });
    mockGetCookie.mockReturnValue(10);
    global.fetch = jest.fn();
  });

  afterAll(() => {
    global.fetch = origFetch;
  });

  it('valida sesión y empresa activa antes de operar', async () => {
    mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    await expect(carrierPaymentGatewayService.getPaymentLinks(10)).rejects.toThrow(
      'Usuario no autenticado'
    );

    mockGetCookie.mockReturnValueOnce(null);
    await expect(carrierPaymentGatewayService.getPaymentLinks()).rejects.toThrow('empresa activa');
  });

  it('getPaymentLinks filtra por company_id y opcionalmente por invoice_id y propaga errores', async () => {
    const okChain = makeChain([{ id: 1, company_id: 10, invoice_id: 50 }]);
    mockSupabase.from.mockReturnValueOnce(okChain);
    const list = await carrierPaymentGatewayService.getPaymentLinks(10, 50);
    expect(list).toHaveLength(1);
    expect(okChain.eq).toHaveBeenCalledWith('company_id', 10);
    expect(okChain.eq).toHaveBeenCalledWith('invoice_id', 50);

    mockSupabase.from.mockReturnValueOnce(makeChain(null, { message: 'db err' }));
    await expect(carrierPaymentGatewayService.getPaymentLinks(10)).rejects.toThrow('db err');
  });

  it('createPaymentLink llama al endpoint autenticado y gestiona errores HTTP', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ paymentLink: { id: 7, provider: 'sandbox_simulado' } }),
    });
    const link = await carrierPaymentGatewayService.createPaymentLink({ invoice_id: 50 });
    expect(link.id).toBe(7);

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Saldo insuficiente' }),
    });
    await expect(
      carrierPaymentGatewayService.createPaymentLink({ invoice_id: 50 })
    ).rejects.toThrow('Saldo insuficiente');
  });

  it('cancelPaymentLink valida existencia, estado permitido y actualiza a cancelado', async () => {
    mockSupabase.from.mockReturnValueOnce(makeChain(null));
    await expect(carrierPaymentGatewayService.cancelPaymentLink(99, 10)).rejects.toThrow(
      'no encontrado'
    );

    mockSupabase.from.mockReturnValueOnce(makeChain({ id: 5, status: 'completado' }));
    await expect(carrierPaymentGatewayService.cancelPaymentLink(5, 10)).rejects.toThrow(
      'Solo se pueden cancelar'
    );

    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 6, status: 'activo' }))
      .mockReturnValueOnce(makeChain(null, { message: 'upd fail' }));
    await expect(carrierPaymentGatewayService.cancelPaymentLink(6, 10)).rejects.toThrow('upd fail');

    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 7, status: 'fallido' }))
      .mockReturnValueOnce(makeChain({ id: 7, status: 'cancelado' }));
    const cancelled = await carrierPaymentGatewayService.cancelPaymentLink(7, 10);
    expect(cancelled.status).toBe('cancelado');
  });

  it('usa mensajes por defecto cuando la respuesta HTTP no es JSON v\u00e1lido', async () => {
    const badJson = {
      ok: false,
      json: async () => {
        throw new Error('not json');
      },
    };
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(badJson)
      .mockResolvedValueOnce(badJson)
      .mockResolvedValueOnce(badJson);

    await expect(carrierPaymentGatewayService.createPaymentLink({ invoice_id: 1 })).rejects.toThrow(
      'No se pudo generar'
    );
    await expect(carrierPaymentGatewayService.getPublicSummary('pay_test_x')).rejects.toThrow(
      'no disponible'
    );
    await expect(
      carrierPaymentGatewayService.executeSandboxAction({ token: 'pay_test_x', action: 'simular_fallo' })
    ).rejects.toThrow('No se pudo ejecutar');

    mockSupabase.from.mockReturnValueOnce(makeChain(null));
    const empty = await carrierPaymentGatewayService.getPaymentLinks(10);
    expect(empty).toEqual([]);
  });

  it('getPublicSummary y executeSandboxAction consumen /api/public/pay-invoice', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ token: 'pay_test_abc', status: 'activo' }),
    });
    const summary = await carrierPaymentGatewayService.getPublicSummary('pay_test_abc');
    expect(summary.status).toBe('activo');

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Caducado' }),
    });
    await expect(carrierPaymentGatewayService.getPublicSummary('pay_test_abc')).rejects.toThrow(
      'Caducado'
    );

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ summary: { token: 'pay_test_abc', status: 'completado' }, message: 'OK' }),
    });
    const exec = await carrierPaymentGatewayService.executeSandboxAction({
      token: 'pay_test_abc',
      action: 'simular_cobro_total',
    });
    expect(exec.summary.status).toBe('completado');

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Rechazado' }),
    });
    await expect(
      carrierPaymentGatewayService.executeSandboxAction({
        token: 'pay_test_abc',
        action: 'simular_cobro_total',
      })
    ).rejects.toThrow('Rechazado');
  });
});
