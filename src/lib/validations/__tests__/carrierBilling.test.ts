import {
  buildInvoicesCsvExport,
  calculateBillingTotals,
  calculateLineTotals,
  canAccessCarrierBilling,
  computeDueDate,
  containsSensitivePaymentSecrets,
  deriveCollectionStatus,
  roundCurrency,
  validateInvoiceGrouping,
  validatePaymentTermsDays,
  validateServiceBillingInput,
  validateTariffInput,
} from '../carrierBilling';
import type { CarrierInvoice, CarrierServiceBilling } from '@/types/carrierBilling';

describe('carrierBilling validations & calculations (Fase 2A)', () => {
  it('redondea importes y calcula líneas con descuentos e IVAs diferenciados por concepto', () => {
    expect(roundCurrency(10.005)).toBe(10.01);
    expect(roundCurrency(Number.NaN)).toBe(0);

    const line = calculateLineTotals({
      category: 'servicio_base',
      description: 'Porte',
      unit: 'viaje',
      quantity: 2,
      unit_price: 150,
      discount_pct: 10,
      vat_rate: 21,
    });
    expect(line).toEqual({
      gross: 300,
      discount: 30,
      taxable_base: 270,
      vat_amount: 56.7,
      line_total: 326.7,
    });

    const totals = calculateBillingTotals([
      {
        category: 'servicio_base',
        description: 'Transporte',
        unit: 'viaje',
        quantity: 1,
        unit_price: 200,
        vat_rate: 21,
      },
      {
        category: 'peaje',
        description: 'Peaje exento/reducido',
        unit: 'unidad',
        quantity: 1,
        unit_price: 50,
        vat_rate: 10,
      },
    ]);
    expect(totals.taxable_base).toBe(250);
    expect(totals.vat_amount).toBe(47);
    expect(totals.total_amount).toBe(297);
    expect(totals.tax_breakdown).toHaveLength(2);
  });

  it('valida plazos legales de pago (Ley 15/2009 art. 41: máx 60 días) y calcula vencimientos', () => {
    expect(validatePaymentTermsDays(30).valid).toBe(true);
    expect(validatePaymentTermsDays(45).warning).toContain('Plazo pactado');
    expect(validatePaymentTermsDays(61).valid).toBe(false);
    expect(validatePaymentTermsDays(-5).valid).toBe(false);

    expect(computeDueDate('2026-11-30', 30)).toBe('2026-12-30');
    expect(() => computeDueDate('not-a-date', 30)).toThrow('Fecha de emisión inválida');
  });

  it('detecta números completos de tarjeta y claves bancarias prohibidos', () => {
    expect(containsSensitivePaymentSecrets('TRF-2026-001')).toBe(false);
    expect(containsSensitivePaymentSecrets('4532 1111 2222 3333')).toBe(true);
    expect(containsSensitivePaymentSecrets('CVV 123')).toBe(true);
  });

  it('valida tarifas y valoraciones de servicios rechazando datos incompletos o inválidos', () => {
    const tariffErrs = validateTariffInput({
      name: '',
      payer_name: '',
      payer_nif: '123',
      unit: 'invalida' as any,
      unit_price: -10,
      vat_rate: 150,
      payment_terms_days: 90,
      valid_from: '2026-12-01',
      valid_to: '2026-11-01',
    });
    expect(tariffErrs.length).toBeGreaterThanOrEqual(6);

    expect(
      validateTariffInput({
        name: 'Tarifa local',
        payer_name: 'Cliente Sur',
        payer_nif: 'B11223344',
        unit: 'viaje',
        unit_price: 120,
        vat_rate: 21,
        payment_terms_days: 30,
        valid_from: '2026-11-01',
      })
    ).toEqual([]);

    const svcErrs = validateServiceBillingInput({
      service_type: 'deca',
      service_id: 0,
      service_reference: '',
      service_date: '2026-11-30',
      transport_status: 'finalizado',
      document_status: 'deca_finalizado',
      payer_name: '',
      payer_nif: '',
      concepts: [],
      payment_terms_days: 75,
      notes: 'Tarjeta 4532111122223333',
    });
    expect(svcErrs.length).toBeGreaterThanOrEqual(5);
  });

  it('bloquea doble facturación, mezcla de clientes y meses distintos en recapitulativa mensual', () => {
    const baseSvc: CarrierServiceBilling = {
      id: 1,
      user_id: 'u1',
      company_id: 10,
      service_type: 'deca',
      service_id: 101,
      service_reference: 'DECA-2026-00001',
      service_date: '2026-11-15',
      transport_status: 'finalizado',
      document_status: 'deca_finalizado',
      billing_status: 'lista_para_facturar',
      payer_name: 'Cliente A',
      payer_nif: 'B11223344',
      concepts: [],
      taxable_base: 100,
      vat_amount: 21,
      total_amount: 121,
      payment_terms_days: 30,
      active_invoice_id: null,
      created_at: '',
      updated_at: '',
    };

    expect(validateInvoiceGrouping([], 'individual').valid).toBe(false);
    expect(validateInvoiceGrouping([baseSvc, { ...baseSvc, id: 2, service_id: 102 }], 'individual').valid).toBe(false);
    expect(
      validateInvoiceGrouping([baseSvc, { ...baseSvc, id: 2, service_id: 102, payer_nif: 'B99999999' }], 'recapitulativa_mensual').valid
    ).toBe(false);
    expect(
      validateInvoiceGrouping([baseSvc, { ...baseSvc, id: 2, service_id: 102, company_id: 20 }], 'recapitulativa_mensual').valid
    ).toBe(false);
    expect(
      validateInvoiceGrouping([{ ...baseSvc, active_invoice_id: 9 }], 'individual').valid
    ).toBe(false);
    expect(
      validateInvoiceGrouping([baseSvc, { ...baseSvc, id: 2, service_id: 102, service_date: '2026-10-15' }], 'recapitulativa_mensual').valid
    ).toBe(false);

    const okMonthly = validateInvoiceGrouping(
      [baseSvc, { ...baseSvc, id: 2, service_id: 102, service_reference: 'DECA-2026-00002' }],
      'recapitulativa_mensual'
    );
    expect(okMonthly.valid).toBe(true);
    expect(okMonthly.periodMonth).toBe('2026-11');
  });

  it('deriva estados de cobro separados (sin_facturar, pendiente, parcial, cobrada, vencida, devuelta)', () => {
    expect(
      deriveCollectionStatus({
        invoiceStatus: 'borrador',
        totalAmount: 121,
        payments: [],
        dueDate: '2026-12-30',
        todayIso: '2026-12-01',
      }).collectionStatus
    ).toBe('sin_facturar');

    expect(
      deriveCollectionStatus({
        invoiceStatus: 'emitida',
        totalAmount: 121,
        payments: [],
        dueDate: '2026-12-30',
        todayIso: '2026-12-01',
      }).collectionStatus
    ).toBe('pendiente');

    expect(
      deriveCollectionStatus({
        invoiceStatus: 'emitida',
        totalAmount: 121,
        payments: [],
        dueDate: '2026-11-15',
        todayIso: '2026-12-01',
      }).collectionStatus
    ).toBe('vencida');

    const partial = deriveCollectionStatus({
      invoiceStatus: 'emitida',
      totalAmount: 121,
      payments: [{ entry_type: 'cobro', amount: 50 }],
      dueDate: '2026-12-30',
      todayIso: '2026-12-01',
    });
    expect(partial.collectionStatus).toBe('parcial');
    expect(partial.pendingAmount).toBe(71);

    const paid = deriveCollectionStatus({
      invoiceStatus: 'emitida',
      totalAmount: 121,
      payments: [
        { entry_type: 'cobro', amount: 50 },
        { entry_type: 'cobro', amount: 71 },
      ],
      dueDate: '2026-12-30',
      todayIso: '2026-12-01',
    });
    expect(paid.collectionStatus).toBe('cobrada');
    expect(paid.pendingAmount).toBe(0);

    const returned = deriveCollectionStatus({
      invoiceStatus: 'emitida',
      totalAmount: 121,
      payments: [
        { entry_type: 'cobro', amount: 121 },
        { entry_type: 'devolucion', amount: 121 },
      ],
      dueDate: '2026-12-30',
      todayIso: '2026-12-01',
    });
    expect(returned.collectionStatus).toBe('devuelta');
    expect(returned.pendingAmount).toBe(121);
  });

  it('separa permisos de conductor vs administración y exporta CSV seguro contra inyección de fórmulas', () => {
    const driver = canAccessCarrierBilling({
      perfilOperativo: 'transportista',
      modules: ['facturacion_transporte'],
      isDriverPortalSession: true,
    });
    expect(driver.canView).toBe(false);

    const readOnly = canAccessCarrierBilling({
      perfilOperativo: 'transportista',
      modules: ['facturacion_transporte'],
      membershipRole: 'lectura',
    });
    expect(readOnly.canView).toBe(true);
    expect(readOnly.canWrite).toBe(false);

    const producerNoMod = canAccessCarrierBilling({
      perfilOperativo: 'productor',
      modules: ['di'],
    });
    expect(producerNoMod.canView).toBe(false);

    const admin = canAccessCarrierBilling({
      perfilOperativo: 'transportista',
      modules: ['facturacion_transporte'],
      membershipRole: 'owner',
    });
    expect(admin.canIssue).toBe(true);

    const csv = buildInvoicesCsvExport([
      {
        invoice_number: 'F-2026-00001',
        series: 'F',
        invoice_type: 'individual',
        invoice_status: 'emitida',
        collection_status: 'pendiente',
        issue_date: '2026-11-30',
        due_date: '2026-12-30',
        issuer_nif: 'B99887766',
        payer_name: '=CMD|calc',
        payer_nif: 'B11223344',
        taxable_base: 100,
        vat_amount: 21,
        total_amount: 121,
        paid_amount: 0,
        pending_amount: 121,
        is_test_mode: true,
        external_sync_status: 'no_enviada',
      } as CarrierInvoice,
    ]);
    expect(csv).toContain("'=CMD|calc");
    expect(csv).toContain('F-2026-00001');
  });
});
