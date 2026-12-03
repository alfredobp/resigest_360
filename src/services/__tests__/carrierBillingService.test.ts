const mockSupabase = {
  auth: {
    getUser: jest.fn(),
  },
  from: jest.fn(),
};

jest.mock('@/lib/supabase/client', () => ({
  createClient: () => mockSupabase,
}));

jest.mock('@/services/tenantContextService', () => ({
  applyTenantScope: jest.fn((q: any, userId: string, companyId?: number | null) => {
    if (companyId) return q.eq('company_id', companyId);
    return q.eq('user_id', userId);
  }),
  getActiveCompanyCookie: jest.fn(() => 10),
}));

const mockHoldedCreateDraft = jest.fn();
const mockHoldedCreateCreditNote = jest.fn();
jest.mock('@/services/holdedService', () => ({
  holdedService: {
    createDraftInvoice: (...args: any[]) => mockHoldedCreateDraft(...args),
    createCreditNote: (...args: any[]) => mockHoldedCreateCreditNote(...args),
  },
}));

const mockAuditLogAction = jest.fn().mockResolvedValue(null);
jest.mock('@/services/auditService', () => ({
  auditService: {
    logAction: (...args: any[]) => mockAuditLogAction(...args),
  },
}));

import { carrierBillingService } from '../carrierBillingService';

const makeChain = (resolvedData: any, error: any = null) => {
  const chain: any = {
    select: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    delete: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    in: jest.fn().mockReturnThis(),
    ilike: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue({ data: resolvedData, error }),
    maybeSingle: jest.fn().mockResolvedValue({ data: resolvedData, error }),
    then: (resolve: any, reject: any) => Promise.resolve({ data: resolvedData, error }).then(resolve, reject),
  };
  return chain;
};

describe('carrierBillingService (Fase 2A — 8 comprobaciones de aceptación del anexo)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'usr-admin-1', email: 'admin@transporte.es' } },
    });
  });

  it('Criterio 1: exige autenticación y aplica aislamiento estricto por empresa en tarifas y facturas', async () => {
    mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    await expect(carrierBillingService.getTariffs()).rejects.toThrow('Usuario no autenticado');

    const chainA = makeChain([{ id: 1, company_id: 10, name: 'Tarifa Empresa A' }]);
    mockSupabase.from.mockReturnValueOnce(chainA);
    const listA = await carrierBillingService.getTariffs(10);
    expect(chainA.eq).toHaveBeenCalledWith('company_id', 10);
    expect(listA).toHaveLength(1);

    const createChain = makeChain({ id: 2, company_id: 10, name: 'Porte Local' });
    mockSupabase.from.mockReturnValueOnce(createChain);
    const created = await carrierBillingService.createTariff({
      company_id: 10,
      payer_name: 'Cliente Sur',
      payer_nif: 'b11223344',
      name: 'Porte Local',
      unit: 'viaje',
      unit_price: 180,
      vat_rate: 21,
      payment_terms_days: 30,
      valid_from: '2026-11-01',
    });
    expect(created.id).toBe(2);

    const delChain = makeChain(null, null);
    mockSupabase.from.mockReturnValueOnce(delChain);
    await expect(carrierBillingService.deleteTariff(2, 10)).resolves.toBeUndefined();
    expect(delChain.eq).toHaveBeenCalledWith('company_id', 10);
  });

  it('saveServiceBilling calcula base/IVA/total y bloquea modificar un servicio ya facturado', async () => {
    // 1. Servicio ya facturado -> rechazo anti-doble-facturación
    mockSupabase.from.mockReturnValueOnce(
      makeChain({ id: 5, active_invoice_id: 99, billing_status: 'facturada' })
    );
    await expect(
      carrierBillingService.saveServiceBilling({
        company_id: 10,
        service_type: 'deca',
        service_id: 101,
        service_reference: 'DECA-2026-00001',
        service_date: '2026-11-30',
        transport_status: 'finalizado',
        document_status: 'deca_finalizado',
        payer_name: 'Cliente A',
        payer_nif: 'B11223344',
        concepts: [
          { category: 'servicio_base', description: 'Porte', unit: 'viaje', quantity: 1, unit_price: 200, vat_rate: 21 },
        ],
      })
    ).rejects.toThrow('ya está incluido en una factura activa');

    // 2. Nueva valoración con esperas y peajes
    mockSupabase.from
      .mockReturnValueOnce(makeChain(null)) // no existe previo
      .mockReturnValueOnce(makeChain({ id: 6, taxable_base: 265, vat_amount: 55.65, total_amount: 320.65 }));

    const saved = await carrierBillingService.saveServiceBilling({
      company_id: 10,
      service_type: 'deca',
      service_id: 102,
      service_reference: 'DECA-2026-00002',
      service_date: '2026-11-30',
      transport_status: 'finalizado',
      document_status: 'deca_finalizado',
      payer_name: 'Cliente A',
      payer_nif: 'B11223344',
      concepts: [
        { category: 'servicio_base', description: 'Porte', unit: 'viaje', quantity: 1, unit_price: 200, vat_rate: 21 },
        { category: 'espera', description: 'Espera 1h', unit: 'hora', quantity: 1, unit_price: 45, vat_rate: 21 },
        { category: 'peaje', description: 'AP-4', unit: 'unidad', quantity: 1, unit_price: 20, vat_rate: 21 },
      ],
    });
    expect(saved.total_amount).toBe(320.65);

    // 3. Actualización de valoración existente aún no facturada
    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 6, active_invoice_id: null, billing_status: 'lista_para_facturar' }))
      .mockReturnValueOnce(makeChain({ id: 6, total_amount: 242 }));
    const updated = await carrierBillingService.saveServiceBilling({
      company_id: 10,
      service_type: 'deca',
      service_id: 102,
      service_reference: 'DECA-2026-00002',
      service_date: '2026-11-30',
      transport_status: 'finalizado',
      document_status: 'deca_finalizado',
      payer_name: 'Cliente A',
      payer_nif: 'B11223344',
      concepts: [
        { category: 'servicio_base', description: 'Porte', unit: 'viaje', quantity: 1, unit_price: 200, vat_rate: 21 },
      ],
    });
    expect(updated.total_amount).toBe(242);
  });

  it('Criterios 2, 3 y 7: factura agrupada mensual concilia servicios, garantiza idempotencia y mantiene modo prueba', async () => {
    // Reintento idempotente -> devuelve existente sin duplicar
    mockSupabase.from.mockReturnValueOnce(
      makeChain({ id: 50, invoice_number: 'F-2026-00001', is_test_mode: true })
    );
    const retryInv = await carrierBillingService.createInvoiceDraft({
      company_id: 10,
      service_billing_ids: [1, 2],
      issuer_name: 'Trans Cádiz S.L.',
      issuer_nif: 'B99887766',
      idempotency_key: 'inv_retry_1',
    });
    expect(retryInv.id).toBe(50);

    // Creación nueva de factura agrupada mensual de 2 servicios del mismo cliente pagador
    const svc1 = {
      id: 1,
      company_id: 10,
      service_type: 'deca',
      service_id: 101,
      service_reference: 'DECA-2026-00001',
      service_date: '2026-11-10',
      billing_status: 'lista_para_facturar',
      payer_name: 'Cliente Sur',
      payer_nif: 'B11223344',
      payment_terms_days: 30,
      active_invoice_id: null,
      concepts: [
        { category: 'servicio_base', description: 'Porte 1', unit: 'viaje', quantity: 1, unit_price: 100, vat_rate: 21 },
      ],
    };
    const svc2 = {
      ...svc1,
      id: 2,
      service_id: 102,
      service_reference: 'DECA-2026-00002',
      service_date: '2026-11-20',
      concepts: [
        { category: 'servicio_base', description: 'Porte 2', unit: 'viaje', quantity: 1, unit_price: 200, vat_rate: 21 },
      ],
    };

    const insertInvChain = makeChain({
      id: 51,
      invoice_number: 'F-2026-00002',
      invoice_type: 'recapitulativa_mensual',
      invoice_status: 'borrador',
      collection_status: 'sin_facturar',
      taxable_base: 300,
      vat_amount: 63,
      total_amount: 363,
      is_test_mode: true,
    });
    const insertLinesChain = makeChain(null, null);
    const lockServicesChain = makeChain(null, null);

    mockSupabase.from
      .mockReturnValueOnce(makeChain(null)) // check idempotency
      .mockReturnValueOnce(makeChain([svc1, svc2])) // load billings
      .mockReturnValueOnce(makeChain([{ invoice_number: 'F-2026-00001' }])) // getNextInvoiceNumber
      .mockReturnValueOnce(insertInvChain)
      .mockReturnValueOnce(insertLinesChain)
      .mockReturnValueOnce(lockServicesChain);

    const grouped = await carrierBillingService.createInvoiceDraft({
      company_id: 10,
      service_billing_ids: [1, 2],
      invoice_type: 'recapitulativa_mensual',
      issue_date: '2026-11-30',
      issuer_name: 'Trans Cádiz S.L.',
      issuer_nif: 'B99887766',
      idempotency_key: 'inv_new_2',
    });

    expect(grouped.invoice_number).toBe('F-2026-00002');
    expect(grouped.total_amount).toBe(363);
    expect(grouped.is_test_mode).toBe(true);
    expect(grouped.lines).toHaveLength(2);
    expect(lockServicesChain.update).toHaveBeenCalledWith(
      expect.objectContaining({ active_invoice_id: 51, billing_status: 'en_borrador' })
    );
  });

  it('Criterio 4: issueInvoice exige revisión humana y rectifyInvoice conserva original, motivo y relación', async () => {
    // Emitir borrador
    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 51, invoice_status: 'borrador', total_amount: 363, due_date: '2026-12-30' }))
      .mockReturnValueOnce(makeChain({ id: 51, invoice_status: 'emitida', collection_status: 'pendiente', pending_amount: 363 }))
      .mockReturnValueOnce(makeChain(null, null));

    const issued = await carrierBillingService.issueInvoice(51, 10);
    expect(issued.invoice_status).toBe('emitida');

    // Rectificar sin motivo -> error
    await expect(
      carrierBillingService.rectifyInvoice({ original_invoice_id: 51, reason: 'no' }, 10)
    ).rejects.toThrow('motivo descriptivo');

    // Rectificar con motivo válido
    const original = {
      id: 51,
      invoice_number: 'F-2026-00002',
      invoice_status: 'emitida',
      issuer_name: 'Trans Cádiz S.L.',
      issuer_nif: 'B99887766',
      payer_name: 'Cliente Sur',
      payer_nif: 'B11223344',
      is_test_mode: true,
      lines: [
        { category: 'servicio_base', description: 'Porte 1', quantity: 1, unit_price: 100, discount_pct: 0, vat_rate: 21 },
      ],
    };

    mockSupabase.from
      .mockReturnValueOnce(makeChain(original))
      .mockReturnValueOnce(makeChain([])) // next R number -> R-2026-00001
      .mockReturnValueOnce(
        makeChain({
          id: 52,
          series: 'R',
          invoice_number: 'R-2026-00001',
          invoice_type: 'rectificativa',
          rectifies_invoice_id: 51,
          rectifies_invoice_number: 'F-2026-00002',
          rectification_reason: 'Error en importe de espera',
          total_amount: -121,
        })
      )
      .mockReturnValueOnce(makeChain(null, null)) // insert rect lines
      .mockReturnValueOnce(makeChain(null, null)); // mark original as rectificada

    const rect = await carrierBillingService.rectifyInvoice(
      { original_invoice_id: 51, reason: 'Error en importe de espera' },
      10
    );
    expect(rect.invoice_number).toBe('R-2026-00001');
    expect(rect.rectifies_invoice_id).toBe(51);
    expect(rect.rectification_reason).toBe('Error en importe de espera');
  });

  it('Criterios 5 y 6: cobros parciales/devoluciones actualizan saldo y envío fallido queda en error/rechazada', async () => {
    // Bloquear cobro en borrador
    mockSupabase.from.mockReturnValueOnce(
      makeChain({ id: 51, invoice_status: 'borrador', total_amount: 121 })
    );
    await expect(
      carrierBillingService.recordPayment(
        { invoice_id: 51, entry_type: 'cobro', payment_date: '2026-12-01', amount: 50, method: 'transferencia' },
        10
      )
    ).rejects.toThrow('borrador o anulada');

    // Bloquear secreto bancario en referencia
    await expect(
      carrierBillingService.recordPayment(
        {
          invoice_id: 51,
          entry_type: 'cobro',
          payment_date: '2026-12-01',
          amount: 50,
          method: 'tarjeta_externa',
          reference: '4532 1111 2222 3333',
        },
        10
      )
    ).rejects.toThrow('números completos de tarjeta');

    // Cobro parcial -> actualiza saldo a parcial
    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 51, invoice_status: 'emitida', total_amount: 121, due_date: '2026-12-30' }))
      .mockReturnValueOnce(makeChain({ id: 700, entry_type: 'cobro', amount: 50 }))
      .mockReturnValueOnce(makeChain([{ entry_type: 'cobro', amount: 50 }]))
      .mockReturnValueOnce(makeChain({ id: 51, paid_amount: 50, pending_amount: 71, collection_status: 'parcial' }));

    const payRes = await carrierBillingService.recordPayment(
      {
        invoice_id: 51,
        entry_type: 'cobro',
        payment_date: '2026-12-01',
        amount: 50,
        method: 'transferencia',
        reference: 'TRF-2026-01',
        evidence_note: 'Extracto bancario',
      },
      10
    );
    expect(payRes.invoice.collection_status).toBe('parcial');
    expect(payRes.invoice.pending_amount).toBe(71);

    // Envío externo fallido nunca se marca como aceptado/enviada
    const syncChain = makeChain({
      id: 51,
      external_provider: 'holded',
      external_sync_status: 'error',
      external_sync_error: 'Timeout Holded API',
    });
    mockSupabase.from.mockReturnValueOnce(syncChain);
    const syncRes = await carrierBillingService.recordExternalSyncResult(
      51,
      {
        provider: 'holded',
        status: 'enviada',
        errorMessage: 'Timeout Holded API',
      },
      10
    );
    expect(syncChain.update).toHaveBeenCalledWith(
      expect.objectContaining({ external_sync_status: 'error', external_invoice_id: null })
    );
    expect(syncRes.external_sync_status).toBe('error');

    // getInvoices recalcula estado vencido al vuelo
    mockSupabase.from.mockReturnValueOnce(
      makeChain([
        {
          id: 51,
          invoice_status: 'emitida',
          collection_status: 'pendiente',
          taxable_base: 100,
          vat_amount: 21,
          total_amount: 121,
          due_date: '2020-01-01',
          payments: [],
        },
      ])
    );
    const invoices = await carrierBillingService.getInvoices(10);
    expect(invoices[0].collection_status).toBe('vencida');

    // getServiceBillings funciona y aplica tenant scope
    const svcChain = makeChain([{ id: 1, service_reference: 'DECA-2026-00001' }]);
    mockSupabase.from.mockReturnValueOnce(svcChain);
    const svcs = await carrierBillingService.getServiceBillings(10);
    expect(svcs).toHaveLength(1);
  });

  it('maneja errores de validación, empresa ausente y fallos de Supabase en todos los métodos', async () => {
    // getTariffs / createTariff / deleteTariff / getServiceBillings / getInvoices con error DB
    mockSupabase.from.mockReturnValueOnce(makeChain(null, { message: 'tariffs fail' }));
    await expect(carrierBillingService.getTariffs(10)).rejects.toThrow('tariffs fail');

    await expect(
      carrierBillingService.createTariff({
        company_id: 10,
        payer_name: '',
        payer_nif: '',
        name: '',
        unit: 'viaje',
        unit_price: -1,
        vat_rate: 21,
        valid_from: '',
      })
    ).rejects.toThrow('nombre de la tarifa');

    mockSupabase.from.mockReturnValueOnce(makeChain(null, { message: 'tariff insert fail' }));
    await expect(
      carrierBillingService.createTariff({
        company_id: 10,
        payer_name: 'Cli',
        payer_nif: 'B11223344',
        name: 'Tar',
        unit: 'viaje',
        unit_price: 50,
        vat_rate: 21,
        valid_from: '2026-11-01',
      })
    ).rejects.toThrow('tariff insert fail');

    mockSupabase.from.mockReturnValueOnce(makeChain(null, { message: 'tariff del fail' }));
    await expect(carrierBillingService.deleteTariff(1, 10)).rejects.toThrow('tariff del fail');

    mockSupabase.from.mockReturnValueOnce(makeChain(null, { message: 'svcs fail' }));
    await expect(carrierBillingService.getServiceBillings(10)).rejects.toThrow('svcs fail');

    mockSupabase.from.mockReturnValueOnce(makeChain(null, { message: 'invs fail' }));
    await expect(carrierBillingService.getInvoices(10)).rejects.toThrow('invs fail');

    // saveServiceBilling con datos inválidos y error en insert/update
    await expect(
      carrierBillingService.saveServiceBilling({
        company_id: 10,
        service_type: 'deca',
        service_id: 0,
        service_reference: '',
        service_date: '2026-11-30',
        transport_status: 'finalizado',
        document_status: 'deca_finalizado',
        payer_name: '',
        payer_nif: '',
        concepts: [],
      })
    ).rejects.toThrow('servicio de transporte válido');

    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 9, active_invoice_id: null, billing_status: 'lista_para_facturar' }))
      .mockReturnValueOnce(makeChain(null, { message: 'upd billing fail' }));
    await expect(
      carrierBillingService.saveServiceBilling({
        company_id: 10,
        service_type: 'deca',
        service_id: 10,
        service_reference: 'DECA-1',
        service_date: '2026-11-30',
        transport_status: 'finalizado',
        document_status: 'deca_finalizado',
        payer_name: 'Cli',
        payer_nif: 'B11223344',
        concepts: [{ category: 'servicio_base', description: 'Porte', unit: 'viaje', quantity: 1, unit_price: 100, vat_rate: 21 }],
      })
    ).rejects.toThrow('upd billing fail');

    mockSupabase.from
      .mockReturnValueOnce(makeChain(null))
      .mockReturnValueOnce(makeChain(null, { message: 'ins billing fail' }));
    await expect(
      carrierBillingService.saveServiceBilling({
        company_id: 10,
        service_type: 'deca',
        service_id: 11,
        service_reference: 'DECA-2',
        service_date: '2026-11-30',
        transport_status: 'finalizado',
        document_status: 'deca_finalizado',
        payer_name: 'Cli',
        payer_nif: 'B11223344',
        concepts: [{ category: 'servicio_base', description: 'Porte', unit: 'viaje', quantity: 1, unit_price: 100, vat_rate: 21 }],
      })
    ).rejects.toThrow('ins billing fail');

    // createInvoiceDraft validaciones y errores
    await expect(
      carrierBillingService.createInvoiceDraft({
        company_id: 10,
        service_billing_ids: [1],
        issuer_name: '',
        issuer_nif: '',
      })
    ).rejects.toThrow('datos fiscales del transportista emisor');

    await expect(
      carrierBillingService.createInvoiceDraft({
        company_id: 10,
        service_billing_ids: [],
        issuer_name: 'Trans',
        issuer_nif: 'B99887766',
      })
    ).rejects.toThrow('al menos un servicio');

    mockSupabase.from.mockReturnValueOnce(makeChain(null, { message: 'load billings err' }));
    await expect(
      carrierBillingService.createInvoiceDraft({
        company_id: 10,
        service_billing_ids: [1],
        issuer_name: 'Trans',
        issuer_nif: 'B99887766',
      })
    ).rejects.toThrow('load billings err');

    // Servicio no pertenece al tenant
    mockSupabase.from.mockReturnValueOnce(makeChain([]));
    await expect(
      carrierBillingService.createInvoiceDraft({
        company_id: 10,
        service_billing_ids: [999],
        issuer_name: 'Trans',
        issuer_nif: 'B99887766',
      })
    ).rejects.toThrow('no pertenecen a tu empresa');

    // Plazo de pago > 60 días rechazado
    mockSupabase.from.mockReturnValueOnce(
      makeChain([
        {
          id: 1,
          company_id: 10,
          service_type: 'deca',
          service_id: 101,
          service_reference: 'DECA-1',
          service_date: '2026-11-10',
          billing_status: 'lista_para_facturar',
          payer_name: 'Cli',
          payer_nif: 'B11223344',
          active_invoice_id: null,
          concepts: [],
        },
      ])
    );
    await expect(
      carrierBillingService.createInvoiceDraft({
        company_id: 10,
        service_billing_ids: [1],
        payment_terms_days: 90,
        issuer_name: 'Trans',
        issuer_nif: 'B99887766',
      })
    ).rejects.toThrow('plazo máximo legal');

    // issueInvoice no encontrada y estado distinto de borrador
    mockSupabase.from.mockReturnValueOnce(makeChain(null));
    await expect(carrierBillingService.issueInvoice(999, 10)).rejects.toThrow('Factura no encontrada');

    mockSupabase.from.mockReturnValueOnce(makeChain({ id: 51, invoice_status: 'emitida' }));
    await expect(carrierBillingService.issueInvoice(51, 10)).rejects.toThrow('Solo se pueden emitir facturas en estado borrador');

    // rectifyInvoice: idempotency hit, not found, non-emitida, lines_override
    mockSupabase.from.mockReturnValueOnce(makeChain({ id: 80, invoice_number: 'R-2026-00008' }));
    const rectHit = await carrierBillingService.rectifyInvoice(
      { original_invoice_id: 51, reason: 'Duplicado retry', idempotency_key: 'rk_1' },
      10
    );
    expect(rectHit.id).toBe(80);

    mockSupabase.from.mockReturnValueOnce(makeChain(null));
    await expect(
      carrierBillingService.rectifyInvoice({ original_invoice_id: 999, reason: 'Motivo valido' }, 10)
    ).rejects.toThrow('Factura original no encontrada');

    mockSupabase.from.mockReturnValueOnce(makeChain({ id: 51, invoice_status: 'borrador' }));
    await expect(
      carrierBillingService.rectifyInvoice({ original_invoice_id: 51, reason: 'Motivo valido' }, 10)
    ).rejects.toThrow('Solo se puede rectificar una factura previamente emitida');

    // recordPayment: importe <= 0, factura no encontrada, error insert y error update
    await expect(
      carrierBillingService.recordPayment(
        { invoice_id: 51, entry_type: 'cobro', payment_date: '2026-12-01', amount: 0, method: 'transferencia' },
        10
      )
    ).rejects.toThrow('mayor que cero');

    mockSupabase.from.mockReturnValueOnce(makeChain(null));
    await expect(
      carrierBillingService.recordPayment(
        { invoice_id: 999, entry_type: 'cobro', payment_date: '2026-12-01', amount: 50, method: 'transferencia' },
        10
      )
    ).rejects.toThrow('Factura no encontrada');

    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 51, invoice_status: 'emitida', total_amount: 100, due_date: '2026-12-30' }))
      .mockReturnValueOnce(makeChain(null, { message: 'pay insert fail' }));
    await expect(
      carrierBillingService.recordPayment(
        { invoice_id: 51, entry_type: 'devolucion', payment_date: '2026-12-01', amount: 50, method: 'transferencia' },
        10
      )
    ).rejects.toThrow('pay insert fail');

    // recordExternalSyncResult con error DB y con status enviada sin error
    mockSupabase.from.mockReturnValueOnce(makeChain({ id: 51, external_sync_status: 'enviada', external_invoice_id: 'hld_1' }));
    const okSync = await carrierBillingService.recordExternalSyncResult(
      51,
      { provider: 'holded', status: 'enviada', externalInvoiceId: 'hld_1' },
      10
    );
    expect(okSync.external_sync_status).toBe('enviada');

    mockSupabase.from.mockReturnValueOnce(makeChain(null, { message: 'sync db fail' }));
    await expect(
      carrierBillingService.recordExternalSyncResult(
        51,
        { provider: 'holded', status: 'rechazada', errorMessage: '422' },
        10
      )
    ).rejects.toThrow('sync db fail');
  });

  it('cubre ramas de empresa activa ausente, errores de inserción/bloqueo/actualización y líneas rectificativas personalizadas', async () => {
    await expect(
      carrierBillingService.createTariff({
        company_id: 0,
        payer_name: 'Cliente',
        payer_nif: 'B11223344',
        name: 'Tarifa',
        unit: 'viaje',
        unit_price: 100,
        vat_rate: 21,
        valid_from: '2026-11-01',
      })
    ).rejects.toThrow('empresa activa');

    mockSupabase.from.mockReturnValueOnce(makeChain([]));
    await expect(carrierBillingService.getTariffs()).resolves.toEqual([]);
    mockSupabase.from.mockReturnValueOnce(makeChain(null, null));
    await expect(carrierBillingService.deleteTariff(5)).resolves.toBeUndefined();
    mockSupabase.from.mockReturnValueOnce(makeChain([]));
    await expect(carrierBillingService.getServiceBillings()).resolves.toEqual([]);
    mockSupabase.from.mockReturnValueOnce(makeChain([]));
    await expect(carrierBillingService.getInvoices()).resolves.toEqual([]);

    const baseSvc = {
      id: 1,
      company_id: 10,
      service_type: 'deca',
      service_id: 101,
      service_reference: 'DECA-1',
      service_date: '2026-11-10',
      billing_status: 'lista_para_facturar',
      payer_name: 'Cliente A',
      payer_nif: 'B11223344',
      active_invoice_id: null,
      concepts: [
        { category: 'servicio_base', description: 'Porte', unit: 'viaje', quantity: 1, unit_price: 100, vat_rate: 21 },
      ],
    };
    mockSupabase.from.mockReturnValueOnce(
      makeChain([baseSvc, { ...baseSvc, id: 2, payer_nif: 'B99999999', payer_name: 'Cliente B' }])
    );
    await expect(
      carrierBillingService.createInvoiceDraft({
        company_id: 10,
        service_billing_ids: [1, 2],
        issuer_name: 'Trans',
        issuer_nif: 'B99887766',
      })
    ).rejects.toThrow('mismo cliente pagador');

    mockSupabase.from
      .mockReturnValueOnce(makeChain([baseSvc]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain(null, { message: 'insert inv err' }));
    await expect(
      carrierBillingService.createInvoiceDraft({
        company_id: 10,
        service_billing_ids: [1],
        issuer_name: 'Trans',
        issuer_nif: 'B99887766',
      })
    ).rejects.toThrow('insert inv err');

    mockSupabase.from
      .mockReturnValueOnce(makeChain([baseSvc]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain({ id: 60, invoice_number: 'F-2026-00001' }))
      .mockReturnValueOnce(makeChain(null, { message: 'insert lines err' }));
    await expect(
      carrierBillingService.createInvoiceDraft({
        company_id: 10,
        service_billing_ids: [1],
        issuer_name: 'Trans',
        issuer_nif: 'B99887766',
      })
    ).rejects.toThrow('insert lines err');

    mockSupabase.from
      .mockReturnValueOnce(makeChain([baseSvc]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain({ id: 61, invoice_number: 'F-2026-00002' }))
      .mockReturnValueOnce(makeChain(null, null))
      .mockReturnValueOnce(makeChain(null, { message: 'lock svcs err' }));
    await expect(
      carrierBillingService.createInvoiceDraft({
        company_id: 10,
        service_billing_ids: [1],
        issuer_name: 'Trans',
        issuer_nif: 'B99887766',
      })
    ).rejects.toThrow('lock svcs err');

    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 61, invoice_status: 'borrador', total_amount: 121, due_date: '2026-12-30' }))
      .mockReturnValueOnce(makeChain(null, { message: 'issue upd err' }));
    await expect(carrierBillingService.issueInvoice(61, 10)).rejects.toThrow('issue upd err');

    const origInv = {
      id: 61,
      invoice_number: 'F-2026-00002',
      invoice_status: 'emitida',
      issuer_name: 'Trans',
      issuer_nif: 'B99887766',
      payer_name: 'Cliente A',
      payer_nif: 'B11223344',
      lines: [],
    };
    mockSupabase.from
      .mockReturnValueOnce(makeChain(origInv))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain(null, { message: 'rect ins err' }));
    await expect(
      carrierBillingService.rectifyInvoice(
        {
          original_invoice_id: 61,
          reason: 'Ajuste parcial pactado',
          lines_override: [
            { category: 'descuento', description: 'Abono espera', unit: 'unidad', quantity: -1, unit_price: 25, vat_rate: 21 },
          ],
        },
        10
      )
    ).rejects.toThrow('rect ins err');

    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 61, invoice_status: 'emitida', total_amount: 121, due_date: '2026-12-30' }))
      .mockReturnValueOnce(makeChain({ id: 701, entry_type: 'cobro', amount: 121 }))
      .mockReturnValueOnce(makeChain([{ entry_type: 'cobro', amount: 121 }]))
      .mockReturnValueOnce(makeChain(null, { message: 'balance upd err' }));
    await expect(
      carrierBillingService.recordPayment(
        { invoice_id: 61, entry_type: 'cobro', payment_date: '2026-12-01', amount: 121, method: 'transferencia' },
        10
      )
    ).rejects.toThrow('balance upd err');
  });

  it('Fase 2B: syncInvoiceWithHolded protege modo prueba, evita duplicados, envía borradores/rectificativas y registra fallos en error', async () => {
    // 1. Factura inexistente
    mockSupabase.from.mockReturnValueOnce(makeChain(null));
    await expect(carrierBillingService.syncInvoiceWithHolded(999, { companyId: 10 })).rejects.toThrow(
      'Factura no encontrada'
    );

    // 2. Factura en borrador -> rechazada antes de sincronizar
    mockSupabase.from.mockReturnValueOnce(
      makeChain({ id: 70, invoice_status: 'borrador', is_test_mode: false })
    );
    await expect(carrierBillingService.syncInvoiceWithHolded(70, { companyId: 10 })).rejects.toThrow(
      'Revisa y emite primero'
    );

    // 3. Factura en modo prueba sin autorización explícita -> bloqueada
    mockSupabase.from.mockReturnValueOnce(
      makeChain({ id: 71, invoice_status: 'emitida', is_test_mode: true })
    );
    await expect(carrierBillingService.syncInvoiceWithHolded(71, { companyId: 10 })).rejects.toThrow(
      'Modo Prueba'
    );

    // 4. Factura ya enviada con external_invoice_id -> idempotente, no reenvía a Holded
    mockSupabase.from.mockReturnValueOnce(
      makeChain({
        id: 72,
        invoice_status: 'emitida',
        is_test_mode: false,
        external_sync_status: 'enviada',
        external_invoice_id: 'hld-existing',
      })
    );
    const idemp = await carrierBillingService.syncInvoiceWithHolded(72, { companyId: 10 });
    expect(idemp.external_invoice_id).toBe('hld-existing');
    expect(mockHoldedCreateDraft).not.toHaveBeenCalled();

    // 5. Éxito con factura ordinaria (approveDoc=false) + auditoría
    const issuedInv = {
      id: 73,
      invoice_number: 'F-2026-00073',
      invoice_type: 'individual',
      invoice_status: 'emitida',
      issue_date: '2026-12-01',
      due_date: '2026-12-31',
      payer_name: 'Cliente Sur',
      payer_nif: 'B11223344',
      taxable_base: 100,
      vat_amount: 21,
      total_amount: 121,
      is_test_mode: true,
      external_sync_status: 'no_enviada',
      lines: [],
    };
    mockHoldedCreateDraft.mockResolvedValueOnce({ id: 'hld-73' });
    mockSupabase.from
      .mockReturnValueOnce(makeChain(issuedInv))
      .mockReturnValueOnce(
        makeChain({ ...issuedInv, external_sync_status: 'enviada', external_invoice_id: 'hld-73' })
      );

    const synced = await carrierBillingService.syncInvoiceWithHolded(73, {
      companyId: 10,
      allowTestModeSync: true,
    });
    expect(synced.external_invoice_id).toBe('hld-73');
    expect(mockHoldedCreateDraft).toHaveBeenCalledWith(expect.objectContaining({ approveDoc: false }));
    expect(mockAuditLogAction).toHaveBeenCalledWith(
      expect.objectContaining({ entidad: 'integracion_holded', accion: 'sincronizar_holded' })
    );

    // 6. Éxito con factura rectificativa -> usa createCreditNote
    const rectInv = {
      ...issuedInv,
      id: 74,
      invoice_number: 'R-2026-00001',
      invoice_type: 'rectificativa',
      is_test_mode: false,
    };
    mockHoldedCreateCreditNote.mockResolvedValueOnce({ invoiceId: 'hld-cn-74' });
    mockSupabase.from
      .mockReturnValueOnce(makeChain(rectInv))
      .mockReturnValueOnce(
        makeChain({ ...rectInv, external_sync_status: 'enviada', external_invoice_id: 'hld-cn-74' })
      );
    const syncedRect = await carrierBillingService.syncInvoiceWithHolded(74, { companyId: 10 });
    expect(syncedRect.external_invoice_id).toBe('hld-cn-74');

    // 7. Fallo de Holded o respuesta sin ID -> persiste estado 'error' y relanza
    mockHoldedCreateDraft.mockResolvedValueOnce({});
    const errUpdateChain = makeChain({ ...issuedInv, external_sync_status: 'error' });
    mockSupabase.from
      .mockReturnValueOnce(makeChain({ ...issuedInv, is_test_mode: false }))
      .mockReturnValueOnce(errUpdateChain);

    await expect(
      carrierBillingService.syncInvoiceWithHolded(73, { companyId: 10 })
    ).rejects.toThrow('identificador válido');
    expect(errUpdateChain.update).toHaveBeenCalledWith(
      expect.objectContaining({ external_sync_status: 'error', external_invoice_id: null })
    );
  });

  it('reintenta numeración ante colisión 23505 y bloquea registrar cobros sobre rectificativas', async () => {
    const svc = {
      id: 1,
      company_id: 10,
      service_type: 'deca',
      service_id: 101,
      service_reference: 'DECA-1',
      service_date: '2026-12-01',
      billing_status: 'lista_para_facturar',
      payer_name: 'Cliente A',
      payer_nif: 'B11223344',
      active_invoice_id: null,
      concepts: [
        { category: 'servicio_base', description: 'Porte', unit: 'viaje', quantity: 1, unit_price: 100, vat_rate: 21 },
      ],
    };

    mockSupabase.from
      .mockReturnValueOnce(makeChain([svc])) // load billings
      .mockReturnValueOnce(makeChain([{ invoice_number: 'F-2026-00001' }])) // 1st next number -> 00002
      .mockReturnValueOnce(makeChain(null, { code: '23505', message: 'duplicate key' })) // collision
      .mockReturnValueOnce(makeChain([{ invoice_number: 'F-2026-00002' }])) // 2nd next number -> 00003
      .mockReturnValueOnce(makeChain({ id: 90, invoice_number: 'F-2026-00003' })) // success
      .mockReturnValueOnce(makeChain(null, null)) // lines
      .mockReturnValueOnce(makeChain(null, null)); // lock

    const retried = await carrierBillingService.createInvoiceDraft({
      company_id: 10,
      service_billing_ids: [1],
      issuer_name: 'Trans',
      issuer_nif: 'B99887766',
    });
    expect(retried.invoice_number).toBe('F-2026-00003');

    // Bloqueo de cobro sobre rectificativa
    mockSupabase.from.mockReturnValueOnce(
      makeChain({ id: 91, invoice_status: 'emitida', invoice_type: 'rectificativa', total_amount: -121 })
    );
    await expect(
      carrierBillingService.recordPayment(
        { invoice_id: 91, entry_type: 'cobro', payment_date: '2026-12-01', amount: 50, method: 'transferencia' },
        10
      )
    ).rejects.toThrow('rectificativa');
  });

  it('cancelInvoiceDraft valida existencia y estado borrador, gestiona errores y libera servicios vinculados', async () => {
    // 1. Factura inexistente
    mockSupabase.from.mockReturnValueOnce(makeChain(null));
    await expect(carrierBillingService.cancelInvoiceDraft(404, 10)).rejects.toThrow(
      'Factura no encontrada'
    );

    // 2. Factura ya emitida -> rechazada
    mockSupabase.from.mockReturnValueOnce(
      makeChain({ id: 92, invoice_status: 'emitida', total_amount: 121 })
    );
    await expect(carrierBillingService.cancelInvoiceDraft(92, 10)).rejects.toThrow(
      'Solo se pueden descartar o anular facturas en estado borrador'
    );

    // 3. Error al actualizar estado a anulada
    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 93, invoice_status: 'borrador', total_amount: 121 }))
      .mockReturnValueOnce(makeChain(null, { message: 'cancel upd err' }));
    await expect(carrierBillingService.cancelInvoiceDraft(93, 10)).rejects.toThrow(
      'Error al anular el borrador: cancel upd err'
    );

    // 4. Camino feliz -> anula borrador y desbloquea carrier_service_billings
    const unlockChain = makeChain(null, null);
    mockSupabase.from
      .mockReturnValueOnce(makeChain({ id: 94, invoice_status: 'borrador', total_amount: 121 }))
      .mockReturnValueOnce(
        makeChain({
          id: 94,
          invoice_number: 'F-2026-00094',
          invoice_status: 'anulada',
          collection_status: 'sin_facturar',
          pending_amount: 0,
        })
      )
      .mockReturnValueOnce(unlockChain);

    const cancelled = await carrierBillingService.cancelInvoiceDraft(94, 10);
    expect(cancelled.invoice_status).toBe('anulada');
    expect(cancelled.pending_amount).toBe(0);
    expect(unlockChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        active_invoice_id: null,
        billing_status: 'lista_para_facturar',
      })
    );
  });
});
