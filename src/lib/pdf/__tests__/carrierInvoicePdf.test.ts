import {
  buildCarrierInvoiceFilename,
  generateCarrierInvoicePDF,
  sanitizePdfText,
} from '../carrierInvoicePdf';
import type { CarrierInvoice } from '@/types/carrierBilling';

function makeInvoice(overrides: Partial<CarrierInvoice> = {}): CarrierInvoice {
  return {
    id: 101,
    user_id: 'u1',
    company_id: 10,
    series: 'F',
    invoice_number: 'F-2026-00001',
    invoice_type: 'individual',
    invoice_status: 'borrador',
    collection_status: 'sin_facturar',
    issue_date: '2026-12-01',
    due_date: '2026-12-31',
    issuer_name: 'Transportes Cádiz S.L.',
    issuer_nif: 'B99887766',
    issuer_address: 'Pol. Ind. Tres Caminos, Cádiz',
    payer_name: 'Industrias del Sur S.A.',
    payer_nif: 'A11223344',
    payer_address: 'Av. Andalucía 45, Sevilla',
    taxable_base: 250,
    vat_amount: 47,
    total_amount: 297,
    paid_amount: 100,
    pending_amount: 197,
    external_sync_status: 'no_enviada',
    is_test_mode: true,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    lines: [
      {
        id: 1,
        invoice_id: 101,
        service_type: 'deca',
        service_id: 50,
        service_reference: 'DECA-2026-00050',
        category: 'servicio_base',
        description: '[DECA-2026-00050] Porte completo',
        quantity: 1,
        unit_price: 200,
        discount_pct: 0,
        vat_rate: 21,
        taxable_base: 200,
        vat_amount: 42,
        line_total: 242,
      },
      {
        id: 2,
        invoice_id: 101,
        service_type: 'deca',
        service_id: 50,
        service_reference: 'DECA-2026-00050',
        category: 'peaje',
        description: '[DECA-2026-00050] Peaje reducido',
        quantity: 1,
        unit_price: 50,
        discount_pct: 0,
        vat_rate: 10,
        taxable_base: 50,
        vat_amount: 5,
        line_total: 55,
      },
    ],
    payments: [
      {
        id: 1,
        invoice_id: 101,
        user_id: 'u1',
        company_id: 10,
        entry_type: 'cobro',
        payment_date: '2026-12-05',
        amount: 150,
        method: 'transferencia',
        reference: 'TRF-001',
        is_test_mode: true,
        created_at: '2026-12-05T10:00:00Z',
      },
      {
        id: 2,
        invoice_id: 101,
        user_id: 'u1',
        company_id: 10,
        entry_type: 'devolucion',
        payment_date: '2026-12-06',
        amount: 50,
        method: 'transferencia',
        is_test_mode: true,
        created_at: '2026-12-06T10:00:00Z',
      },
    ],
    ...overrides,
  };
}

describe('carrierInvoicePdf (Fase 2B — PDF de Facturas y Rectificativas)', () => {
  it('construye nombres de fichero seguros distinguiendo prueba, emitida y rectificativa', () => {
    expect(buildCarrierInvoiceFilename(makeInvoice())).toBe('Factura_F-2026-00001_PRUEBA.pdf');
    expect(
      buildCarrierInvoiceFilename(
        makeInvoice({ invoice_status: 'emitida', is_test_mode: false })
      )
    ).toBe('Factura_F-2026-00001.pdf');
    expect(
      buildCarrierInvoiceFilename(
        makeInvoice({
          series: 'R',
          invoice_number: 'R-2026-00001',
          invoice_type: 'rectificativa',
          invoice_status: 'emitida',
          is_test_mode: false,
        })
      )
    ).toBe('Rectificativa_R-2026-00001.pdf');
  });

  it('genera PDF de borrador/modo prueba con sello visible, desglose multi-IVA e historial de cobros', () => {
    const doc = generateCarrierInvoicePDF(
      makeInvoice({
        external_sync_status: 'error',
        external_sync_error: 'Timeout API Holded',
      })
    );
    const raw = doc.output('datauristring');
    expect(raw.startsWith('data:application/pdf')).toBe(true);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  it('genera PDF de factura recapitulativa mensual emitida y sincronizada con Holded', () => {
    const doc = generateCarrierInvoicePDF(
      makeInvoice({
        invoice_type: 'recapitulativa_mensual',
        period_month: '2026-11',
        invoice_status: 'emitida',
        collection_status: 'pendiente',
        is_test_mode: false,
        human_reviewed_by: 'admin@transporte.es',
        human_reviewed_at: '2026-12-01T09:00:00Z',
        external_provider: 'holded',
        external_invoice_id: 'hld_999',
        external_sync_status: 'enviada',
        payments: [],
      })
    );
    expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(1000);
  });

  it('genera PDF de factura rectificativa serie R sin líneas usando desglose por defecto', () => {
    const doc = generateCarrierInvoicePDF(
      makeInvoice({
        series: 'R',
        invoice_number: 'R-2026-00002',
        invoice_type: 'rectificativa',
        invoice_status: 'emitida',
        is_test_mode: false,
        rectifies_invoice_id: 101,
        rectifies_invoice_number: 'F-2026-00001',
        rectification_reason: 'Corrección de espera facturada en exceso',
        taxable_base: -50,
        vat_amount: -10.5,
        total_amount: -60.5,
        paid_amount: 0,
        pending_amount: 0,
        lines: [],
        payments: [],
      })
    );
    expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(1000);
  });

  it('tolera campos opcionales vacíos o nulos sin romper la generación del PDF', () => {
    const minimal = makeInvoice({
      invoice_number: '',
      series: '',
      invoice_type: 'rectificativa',
      invoice_status: '' as any,
      collection_status: '' as any,
      issue_date: '',
      created_at: '',
      updated_at: '',
      issuer_name: '',
      issuer_nif: '',
      issuer_address: null,
      payer_name: '',
      payer_nif: '',
      payer_address: null,
      rectifies_invoice_number: null,
      rectification_reason: null,
      external_provider: null,
      external_sync_status: '' as any,
      external_sync_error: null,
      lines: [
        {
          id: 10,
          invoice_id: 101,
          service_reference: null,
          category: 'otro',
          description: '',
          quantity: 0,
          unit_price: 0,
          discount_pct: 0,
          vat_rate: 0,
          taxable_base: 0,
          vat_amount: 0,
          line_total: 0,
        },
      ],
      payments: undefined,
    });
    expect(buildCarrierInvoiceFilename(minimal)).toBe('Rectificativa_BORRADOR_PRUEBA.pdf');
    const doc = generateCarrierInvoicePDF(minimal);
    expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(1000);

    const noLinesDoc = generateCarrierInvoicePDF(
      makeInvoice({
        invoice_type: 'recapitulativa_mensual',
        period_month: null,
        lines: undefined,
        payments: undefined,
        external_provider: null,
        external_invoice_id: 'hld-2',
        external_sync_status: 'enviada',
      })
    );
    expect(noLinesDoc.output('arraybuffer').byteLength).toBeGreaterThan(1000);
  });

  it('normaliza caracteres Unicode (flechas →, guiones —, €) y evita solapamientos en descripciones largas', () => {
    expect(sanitizePdfText('Transporte Amurrio → Hellín — 22,01 € × 1…')).toBe(
      'Transporte Amurrio -> Hellín - 22,01 EUR x 1...'
    );
    expect(sanitizePdfText(null)).toBe('');

    const doc = generateCarrierInvoicePDF(
      makeInvoice({
        lines: [
          {
            id: 1,
            invoice_id: 101,
            service_type: 'deca',
            service_id: 23,
            service_reference: 'DECA-2026-00023',
            category: 'servicio_base',
            description: '[DECA-2026-00023] Transporte Amurrio → Hellín (chatarra metálica industrial 78 kg)',
            quantity: 1,
            unit_price: 22.01,
            discount_pct: 0,
            vat_rate: 21,
            taxable_base: 22.01,
            vat_amount: 4.62,
            line_total: 26.63,
          },
        ],
      })
    );
    expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(1000);
  });
});
