// ==============================================================================
// RESIGEST 360 - TIPOS DE FACTURACIÓN Y COBRO PARA TRANSPORTISTAS (FASE 2A)
// Separa estrictamente 4 dimensiones de estado:
//   1. Transporte  2. Documental (DI/DeCA)  3. Factura  4. Cobro
// Referencias: RD 1619/2012, Ley 15/2009 art. 41 (morosidad), Art. 30 CCom.
// ==============================================================================

export type TariffUnit = 'viaje' | 'hora' | 'km' | 'tonelada';

export type CarrierTransportStatus = 'pendiente' | 'en_curso' | 'entregado' | 'finalizado';

export type CarrierDocumentStatus =
  | 'sin_di'
  | 'deca_vigente'
  | 'deca_finalizado'
  | 'di_en_curso'
  | 'di_aceptado';

export type CarrierInvoiceStatus =
  | 'borrador'
  | 'emitida'
  | 'rectificada'
  | 'anulada';

export type CarrierServiceBillingStatus =
  | 'pendiente_valorar'
  | 'lista_para_facturar'
  | 'en_borrador'
  | 'facturada';

export type CarrierCollectionStatus =
  | 'sin_facturar'
  | 'pendiente'
  | 'parcial'
  | 'cobrada'
  | 'vencida'
  | 'devuelta';

export type ExternalInvoiceSyncStatus =
  | 'no_enviada'
  | 'pendiente'
  | 'enviada'
  | 'error'
  | 'rechazada';

export type BillingConceptCategory =
  | 'servicio_base'
  | 'espera'
  | 'peaje'
  | 'suplemento_adr'
  | 'descuento'
  | 'otro';

export type PaymentMethodType =
  | 'transferencia'
  | 'domiciliacion'
  | 'pagare'
  | 'tarjeta_externa'
  | 'otro';

export type PaymentEntryType = 'cobro' | 'devolucion' | 'ajuste';

export interface CarrierTariff {
  id: number;
  user_id: string;
  company_id: number;
  payer_company_id?: number | null;
  payer_name: string;
  payer_nif: string;
  payer_address?: string | null;
  payer_email?: string | null;
  name: string;
  unit: TariffUnit;
  unit_price: number;
  vat_rate: number; // Configurable por concepto/operación (nunca fijo único)
  payment_terms_days: number; // Ley 15/2009 art. 41 / Ley morosidad (def. 30, máx. 60)
  valid_from: string; // YYYY-MM-DD
  valid_to?: string | null; // YYYY-MM-DD
  notes?: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CarrierTariffInput {
  company_id?: number | null;
  payer_company_id?: number | null;
  payer_name: string;
  payer_nif: string;
  payer_address?: string | null;
  payer_email?: string | null;
  name: string;
  unit: TariffUnit;
  unit_price: number;
  vat_rate: number;
  payment_terms_days?: number;
  valid_from: string;
  valid_to?: string | null;
  notes?: string | null;
  active?: boolean;
}

export interface BillingConceptItem {
  category: BillingConceptCategory;
  description: string;
  unit: TariffUnit | 'unidad';
  quantity: number;
  unit_price: number;
  discount_pct?: number;
  vat_rate: number;
  justification?: string;
}

export interface CalculatedLineTotals {
  gross: number;
  discount: number;
  taxable_base: number;
  vat_amount: number;
  line_total: number;
}

export interface TaxBreakdownEntry {
  vat_rate: number;
  taxable_base: number;
  vat_amount: number;
  total: number;
}

export interface CarrierServiceBilling {
  id: number;
  user_id: string;
  company_id: number;
  service_type: 'deca' | 'di';
  service_id: number;
  service_reference: string;
  service_date: string; // YYYY-MM-DD
  transport_status: CarrierTransportStatus;
  document_status: CarrierDocumentStatus;
  billing_status: CarrierServiceBillingStatus;
  payer_company_id?: number | null;
  payer_name: string;
  payer_nif: string;
  payer_address?: string | null;
  tariff_id?: number | null;
  concepts: BillingConceptItem[];
  taxable_base: number;
  vat_amount: number;
  total_amount: number;
  payment_terms_days: number;
  active_invoice_id?: number | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CarrierServiceBillingInput {
  company_id?: number | null;
  service_type: 'deca' | 'di';
  service_id: number;
  service_reference: string;
  service_date: string;
  transport_status: CarrierTransportStatus;
  document_status: CarrierDocumentStatus;
  payer_company_id?: number | null;
  payer_name: string;
  payer_nif: string;
  payer_address?: string | null;
  tariff_id?: number | null;
  concepts: BillingConceptItem[];
  payment_terms_days?: number;
  notes?: string | null;
}

export interface CarrierInvoiceLine {
  id?: number;
  invoice_id?: number;
  service_billing_id?: number | null;
  service_type?: 'deca' | 'di' | null;
  service_id?: number | null;
  service_reference?: string | null;
  category: BillingConceptCategory;
  description: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  vat_rate: number;
  taxable_base: number;
  vat_amount: number;
  line_total: number;
}

export interface CarrierInvoicePayment {
  id: number;
  invoice_id: number;
  user_id: string;
  company_id: number;
  entry_type: PaymentEntryType;
  payment_date: string; // YYYY-MM-DD
  amount: number; // Siempre positivo; devolucion resta del neto cobrado
  method: PaymentMethodType;
  reference?: string | null;
  evidence_note?: string | null;
  external_event_id?: string | null;
  is_test_mode: boolean;
  created_by_email?: string | null;
  created_at: string;
}

export interface CarrierInvoice {
  id: number;
  user_id: string;
  company_id: number;
  series: string; // 'F' ordinaria, 'R' rectificativa
  invoice_number: string; // F-2026-00001 / R-2026-00001
  invoice_type: 'individual' | 'recapitulativa_mensual' | 'rectificativa';
  invoice_status: CarrierInvoiceStatus;
  collection_status: CarrierCollectionStatus;
  issue_date: string; // YYYY-MM-DD
  due_date: string; // YYYY-MM-DD
  period_month?: string | null; // YYYY-MM para recapitulativas
  issuer_name: string;
  issuer_nif: string;
  issuer_address?: string | null;
  payer_company_id?: number | null;
  payer_name: string;
  payer_nif: string;
  payer_address?: string | null;
  taxable_base: number;
  vat_amount: number;
  total_amount: number;
  paid_amount: number;
  pending_amount: number;
  rectifies_invoice_id?: number | null;
  rectifies_invoice_number?: string | null;
  rectification_reason?: string | null;
  external_provider?: 'holded' | null;
  external_invoice_id?: string | null;
  external_sync_status: ExternalInvoiceSyncStatus;
  external_sync_error?: string | null;
  is_test_mode: boolean; // Por defecto true en pruebas (sin envío fiscal ni cargo real)
  human_reviewed_by?: string | null;
  human_reviewed_at?: string | null;
  idempotency_key?: string | null;
  notes?: string | null;
  lines?: CarrierInvoiceLine[];
  payments?: CarrierInvoicePayment[];
  created_at: string;
  updated_at: string;
}

export interface CreateCarrierInvoiceInput {
  company_id?: number | null;
  service_billing_ids: number[];
  invoice_type?: 'individual' | 'recapitulativa_mensual';
  issue_date?: string;
  payment_terms_days?: number;
  issuer_name: string;
  issuer_nif: string;
  issuer_address?: string | null;
  notes?: string | null;
  idempotency_key?: string;
  is_test_mode?: boolean;
}

export interface RectifyCarrierInvoiceInput {
  original_invoice_id: number;
  reason: string;
  issue_date?: string;
  lines_override?: BillingConceptItem[];
  idempotency_key?: string;
}

export interface RecordPaymentInput {
  invoice_id: number;
  entry_type: PaymentEntryType;
  payment_date: string;
  amount: number;
  method: PaymentMethodType;
  reference?: string | null;
  evidence_note?: string | null;
  is_test_mode?: boolean;
}

export interface CarrierBillingPermissions {
  canView: boolean;
  canWrite: boolean;
  canIssue: boolean;
  canManagePayments: boolean;
  denialReason?: string;
}

// ==============================================================================
// FASE 2C: PASARELA DE PAGO DE PRUEBA (STRIPE TEST + SANDBOX SIN CUSTODIA)
// ==============================================================================

export type PaymentLinkProvider = 'stripe_test' | 'sandbox_simulado';

export type PaymentLinkStatus =
  | 'activo'
  | 'completado'
  | 'fallido'
  | 'expirado'
  | 'reembolsado'
  | 'cancelado';

export type SandboxPaymentAction =
  | 'simular_cobro_total'
  | 'simular_cobro_parcial'
  | 'simular_fallo'
  | 'simular_devolucion';

export interface CarrierPaymentLink {
  id: number;
  user_id: string;
  company_id: number;
  invoice_id: number;
  token: string;
  provider: PaymentLinkProvider;
  provider_session_id?: string | null;
  provider_account_id?: string | null;
  checkout_url: string;
  amount: number;
  currency: string;
  status: PaymentLinkStatus;
  is_test_mode: boolean;
  expires_at?: string | null;
  last_error?: string | null;
  idempotency_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreatePaymentLinkInput {
  invoice_id: number;
  amount?: number;
  force_sandbox?: boolean;
  idempotency_key?: string;
}

export interface PublicInvoicePaymentSummary {
  token: string;
  provider: PaymentLinkProvider;
  status: PaymentLinkStatus;
  amount: number;
  currency: string;
  is_test_mode: boolean;
  last_error?: string | null;
  expires_at?: string | null;
  invoice: {
    id: number;
    invoice_number: string;
    issue_date: string;
    due_date: string;
    issuer_name: string;
    issuer_nif: string;
    payer_name: string;
    payer_nif: string;
    total_amount: number;
    paid_amount: number;
    pending_amount: number;
    collection_status: CarrierCollectionStatus;
  };
}
