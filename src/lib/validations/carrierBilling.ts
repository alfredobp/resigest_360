// ==============================================================================
// RESIGEST 360 - MOTOR DE VALIDACIONES Y CÁLCULOS DE FACTURACIÓN TRANSPORTE
// Cumplimiento: RD 1619/2012, Ley 15/2009 art. 41 (morosidad), Art. 30 CCom.
// Garantiza separación de estados, precisión decimal, no custodia de tarjetas
// y reglas de agrupación mensual / rectificación.
// ==============================================================================

import type {
  BillingConceptItem,
  CalculatedLineTotals,
  CarrierBillingPermissions,
  CarrierCollectionStatus,
  CarrierInvoice,
  CarrierInvoicePayment,
  CarrierInvoiceStatus,
  CarrierServiceBilling,
  CarrierTariffInput,
  CarrierServiceBillingInput,
  TaxBreakdownEntry,
} from '@/types/carrierBilling';
import type { AppModule, MembershipRole, OperationalProfile } from '@/types/wasteManagement';
import { canWriteWithMembershipRole } from '@/lib/profiles/moduleCatalog';

export const MAX_TRANSPORT_PAYMENT_TERMS_DAYS = 60;
export const DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS = 30;
export const ALLOWED_VAT_RATES = [0, 4, 10, 21] as const;

// Detecta números de tarjeta (13-19 dígitos) o claves bancarias en campos de texto libre
const SENSITIVE_BANK_PATTERN = /\b(?:\d[ -]?){13,19}\b|cvv|cvc|pin\s+bancario|clave\s+banca/i;

/**
 * Redondea un importe monetario a 2 decimales con estabilidad aritmética.
 */
export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Valida el plazo de vencimiento conforme a la Ley 15/2009 art. 41 y Ley de Morosidad.
 */
export function validatePaymentTermsDays(days: number): {
  valid: boolean;
  error?: string;
  warning?: string;
} {
  if (!Number.isInteger(days) || days < 0) {
    return { valid: false, error: 'El plazo de pago debe ser un número entero mayor o igual a 0 días.' };
  }
  if (days > MAX_TRANSPORT_PAYMENT_TERMS_DAYS) {
    return {
      valid: false,
      error: `El plazo máximo legal de pago en transporte terrestre es de ${MAX_TRANSPORT_PAYMENT_TERMS_DAYS} días (Ley 15/2009 art. 41 y normativa de morosidad).`,
    };
  }
  if (days > DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS) {
    return {
      valid: true,
      warning: `Plazo pactado de ${days} días (el plazo general por defecto es de 30 días; requiere acuerdo expreso sin superar 60 días).`,
    };
  }
  return { valid: true };
}

/**
 * Calcula la fecha de vencimiento (YYYY-MM-DD) sumando días naturales a la fecha de emisión.
 */
export function computeDueDate(issueDateIso: string, paymentTermsDays: number): string {
  const base = new Date(`${issueDateIso.split('T')[0]}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    throw new Error('Fecha de emisión inválida.');
  }
  base.setUTCDate(base.getUTCDate() + Math.max(0, Math.trunc(paymentTermsDays)));
  return base.toISOString().split('T')[0];
}

/**
 * Calcula importe bruto, descuento, base imponible, cuota de IVA y total de una línea.
 */
export function calculateLineTotals(item: BillingConceptItem): CalculatedLineTotals {
  const qty = Number(item.quantity) || 0;
  const unitPrice = Number(item.unit_price) || 0;
  const discountPct = Math.min(100, Math.max(0, Number(item.discount_pct) || 0));
  const vatRate = Math.min(100, Math.max(0, Number(item.vat_rate) || 0));

  const gross = roundCurrency(qty * unitPrice);
  const discount = roundCurrency(gross * (discountPct / 100));
  const taxable_base = roundCurrency(gross - discount);
  const vat_amount = roundCurrency(taxable_base * (vatRate / 100));
  const line_total = roundCurrency(taxable_base + vat_amount);

  return { gross, discount, taxable_base, vat_amount, line_total };
}

/**
 * Calcula totales agregados y desglose por tipo de IVA para un conjunto de líneas.
 */
export function calculateBillingTotals(items: BillingConceptItem[]): {
  taxable_base: number;
  vat_amount: number;
  total_amount: number;
  tax_breakdown: TaxBreakdownEntry[];
} {
  const byRate = new Map<number, { base: number; vat: number; total: number }>();

  for (const item of items) {
    const line = calculateLineTotals(item);
    const rate = roundCurrency(Math.min(100, Math.max(0, Number(item.vat_rate) || 0)));
    const acc = byRate.get(rate) || { base: 0, vat: 0, total: 0 };
    acc.base = roundCurrency(acc.base + line.taxable_base);
    acc.vat = roundCurrency(acc.vat + line.vat_amount);
    acc.total = roundCurrency(acc.total + line.line_total);
    byRate.set(rate, acc);
  }

  let taxable_base = 0;
  let vat_amount = 0;
  const tax_breakdown: TaxBreakdownEntry[] = [];

  for (const [vat_rate, acc] of Array.from(byRate.entries()).sort((a, b) => a[0] - b[0])) {
    const recalculatedVat = roundCurrency(acc.base * (vat_rate / 100));
    const entryTotal = roundCurrency(acc.base + recalculatedVat);
    taxable_base = roundCurrency(taxable_base + acc.base);
    vat_amount = roundCurrency(vat_amount + recalculatedVat);
    tax_breakdown.push({
      vat_rate,
      taxable_base: acc.base,
      vat_amount: recalculatedVat,
      total: entryTotal,
    });
  }

  return {
    taxable_base,
    vat_amount,
    total_amount: roundCurrency(taxable_base + vat_amount),
    tax_breakdown,
  };
}

/**
 * Comprueba que un texto de referencia/evidencia no contenga números completos de tarjeta ni claves bancarias.
 */
export function containsSensitivePaymentSecrets(text?: string | null): boolean {
  if (!text) return false;
  return SENSITIVE_BANK_PATTERN.test(text);
}

/**
 * Valida una tarifa de cliente antes de guardarla.
 */
export function validateTariffInput(input: CarrierTariffInput): string[] {
  const errors: string[] = [];
  if (!input.name?.trim()) errors.push('El nombre de la tarifa es obligatorio.');
  if (!input.payer_name?.trim()) errors.push('La razón social del cliente pagador es obligatoria.');
  if (!input.payer_nif?.trim() || input.payer_nif.trim().length < 8) {
    errors.push('El NIF/CIF del cliente pagador es obligatorio.');
  }
  if (!['viaje', 'hora', 'km', 'tonelada'].includes(input.unit)) {
    errors.push('La unidad de tarifa debe ser viaje, hora, km o tonelada.');
  }
  if (!Number.isFinite(input.unit_price) || input.unit_price < 0) {
    errors.push('El precio unitario debe ser mayor o igual a 0.');
  }
  if (!Number.isFinite(input.vat_rate) || input.vat_rate < 0 || input.vat_rate > 100) {
    errors.push('El tipo de IVA debe estar entre 0% y 100%.');
  }
  const days = input.payment_terms_days ?? DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS;
  const termsCheck = validatePaymentTermsDays(days);
  if (!termsCheck.valid && termsCheck.error) {
    errors.push(termsCheck.error);
  }
  if (!input.valid_from?.trim()) {
    errors.push('La fecha de inicio de vigencia es obligatoria.');
  }
  if (input.valid_to && input.valid_from && input.valid_to < input.valid_from) {
    errors.push('La fecha fin de vigencia no puede ser anterior a la fecha de inicio.');
  }
  return errors;
}

/**
 * Valida una valoración económica de servicio (DeCA o DI) antes de persistirla.
 */
export function validateServiceBillingInput(input: CarrierServiceBillingInput): string[] {
  const errors: string[] = [];
  if (!input.service_id || input.service_id <= 0) {
    errors.push('Debes vincular un servicio de transporte válido (DeCA o DI).');
  }
  if (!input.service_reference?.trim()) {
    errors.push('La referencia del servicio es obligatoria.');
  }
  if (!input.payer_name?.trim() || !input.payer_nif?.trim()) {
    errors.push('Los datos fiscales del cliente pagador (razón social y NIF) son obligatorios.');
  }
  if (!Array.isArray(input.concepts) || input.concepts.length === 0) {
    errors.push('Debes incluir al menos un concepto facturable.');
  } else {
    for (const c of input.concepts) {
      if (!c.description?.trim()) {
        errors.push('Todos los conceptos deben tener una descripción.');
        break;
      }
      if (!Number.isFinite(c.quantity) || c.quantity === 0) {
        errors.push('La cantidad de cada concepto debe ser distinta de cero.');
        break;
      }
      if (!Number.isFinite(c.unit_price)) {
        errors.push('El precio unitario de cada concepto debe ser un número válido.');
        break;
      }
    }
  }
  const termsCheck = validatePaymentTermsDays(
    input.payment_terms_days ?? DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS
  );
  if (!termsCheck.valid && termsCheck.error) {
    errors.push(termsCheck.error);
  }
  if (containsSensitivePaymentSecrets(input.notes)) {
    errors.push('No se permite almacenar números de tarjeta ni claves bancarias en las observaciones.');
  }
  return errors;
}

/**
 * Valida reglas anti-doble-facturación y agrupación recapitulativa mensual (RD 1619/2012 art. 13).
 */
export function validateInvoiceGrouping(
  billings: CarrierServiceBilling[],
  invoiceType: 'individual' | 'recapitulativa_mensual'
): { valid: boolean; error?: string; periodMonth?: string } {
  if (!billings || billings.length === 0) {
    return { valid: false, error: 'Selecciona al menos un servicio pendiente de facturar.' };
  }
  if (invoiceType === 'individual' && billings.length > 1) {
    return {
      valid: false,
      error: 'Una factura individual solo puede incluir un servicio. Selecciona «Factura agrupada mensual» para varios servicios.',
    };
  }

  const firstNif = billings[0].payer_nif.trim().toUpperCase();
  const firstCompanyId = billings[0].company_id;
  const seenServices = new Set<string>();
  const months = new Set<string>();

  for (const b of billings) {
    if (b.company_id !== firstCompanyId) {
      return { valid: false, error: 'No se pueden mezclar servicios de distintas empresas emisoras.' };
    }
    if (b.payer_nif.trim().toUpperCase() !== firstNif) {
      return {
        valid: false,
        error: 'Todos los servicios de una factura agrupada deben pertenecer al mismo cliente pagador (NIF).',
      };
    }
    if (b.active_invoice_id || b.billing_status === 'facturada' || b.billing_status === 'en_borrador') {
      return {
        valid: false,
        error: `El servicio ${b.service_reference} ya está vinculado a una factura o borrador activo. No se puede facturar dos veces.`,
      };
    }
    const key = `${b.service_type}:${b.service_id}`;
    if (seenServices.has(key)) {
      return {
        valid: false,
        error: `El servicio ${b.service_reference} aparece duplicado en la selección.`,
      };
    }
    seenServices.add(key);

    if (b.service_date) {
      months.add(b.service_date.slice(0, 7));
    }
  }

  if (invoiceType === 'recapitulativa_mensual' && months.size > 1) {
    return {
      valid: false,
      error: 'La factura recapitulativa mensual solo puede agrupar servicios prestados dentro del mismo mes natural (RD 1619/2012 art. 13).',
    };
  }

  return {
    valid: true,
    periodMonth: months.size === 1 ? Array.from(months)[0] : undefined,
  };
}

/**
 * Calcula saldo neto cobrado, saldo pendiente y estado de cobro separado del estado de factura/transporte.
 */
export function deriveCollectionStatus(params: {
  invoiceStatus: CarrierInvoiceStatus;
  totalAmount: number;
  payments: Array<Pick<CarrierInvoicePayment, 'entry_type' | 'amount'>>;
  dueDate: string;
  todayIso?: string;
}): {
  paidAmount: number;
  returnedAmount: number;
  pendingAmount: number;
  collectionStatus: CarrierCollectionStatus;
} {
  const { invoiceStatus, totalAmount, payments, dueDate } = params;
  const today = (params.todayIso || new Date().toISOString()).split('T')[0];

  if (invoiceStatus === 'borrador' || invoiceStatus === 'anulada') {
    return {
      paidAmount: 0,
      returnedAmount: 0,
      pendingAmount: invoiceStatus === 'borrador' ? roundCurrency(totalAmount) : 0,
      collectionStatus: 'sin_facturar',
    };
  }

  let cobros = 0;
  let devoluciones = 0;
  for (const p of payments) {
    const amt = Math.abs(Number(p.amount) || 0);
    if (p.entry_type === 'devolucion') {
      devoluciones = roundCurrency(devoluciones + amt);
    } else {
      cobros = roundCurrency(cobros + amt);
    }
  }

  const paidAmount = roundCurrency(Math.max(0, cobros - devoluciones));
  const pendingAmount = roundCurrency(Math.max(0, roundCurrency(totalAmount) - paidAmount));

  let collectionStatus: CarrierCollectionStatus;
  if (roundCurrency(totalAmount) <= 0 || pendingAmount <= 0.005) {
    collectionStatus = 'cobrada';
  } else if (devoluciones > 0 && paidAmount === 0) {
    collectionStatus = 'devuelta';
  } else if (paidAmount > 0 && pendingAmount > 0) {
    collectionStatus = 'parcial';
  } else if (dueDate && today > dueDate.split('T')[0]) {
    collectionStatus = 'vencida';
  } else {
    collectionStatus = 'pendiente';
  }

  return {
    paidAmount,
    returnedAmount: devoluciones,
    pendingAmount,
    collectionStatus,
  };
}

/**
 * Separación de permisos: administración del transportista vs conductores / solo lectura.
 */
export function canAccessCarrierBilling(options: {
  perfilOperativo: OperationalProfile;
  modules: AppModule[];
  membershipRole?: MembershipRole;
  isAdmin?: boolean;
  isDriverPortalSession?: boolean;
}): CarrierBillingPermissions {
  const {
    perfilOperativo,
    modules,
    membershipRole,
    isAdmin = false,
    isDriverPortalSession = false,
  } = options;

  if (isDriverPortalSession) {
    return {
      canView: false,
      canWrite: false,
      canIssue: false,
      canManagePayments: false,
      denialReason: 'El acceso de conductor está separado de tarifas, facturación y cobros.',
    };
  }

  const hasModule =
    isAdmin ||
    modules.includes('facturacion_transporte') ||
    perfilOperativo === 'transportista' ||
    perfilOperativo === 'completo';

  if (!hasModule) {
    return {
      canView: false,
      canWrite: false,
      canIssue: false,
      canManagePayments: false,
      denialReason: 'El módulo de Facturación y Cobros de Transporte no está activo para este perfil.',
    };
  }

  const canWrite = canWriteWithMembershipRole(membershipRole, isAdmin);
  return {
    canView: true,
    canWrite,
    canIssue: canWrite,
    canManagePayments: canWrite,
    ...(canWrite ? {} : { denialReason: 'Tu rol actual es de solo lectura.' }),
  };
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[;"\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

/**
 * Exportación CSV mercantil/fiscal (conservación >= 6 años, Art. 30 CCom).
 */
export function buildInvoicesCsvExport(invoices: CarrierInvoice[]): string {
  const headers = [
    'NumeroFactura',
    'Serie',
    'Tipo',
    'EstadoFactura',
    'EstadoCobro',
    'FechaEmision',
    'FechaVencimiento',
    'EmisorNIF',
    'ClientePagador',
    'ClienteNIF',
    'BaseImponible',
    'IVA',
    'Total',
    'Cobrado',
    'Pendiente',
    'RectificaA',
    'MotivoRectificacion',
    'ModoPrueba',
    'EstadoSincroExterna',
  ];

  const rows = invoices.map((inv) =>
    [
      inv.invoice_number,
      inv.series,
      inv.invoice_type,
      inv.invoice_status,
      inv.collection_status,
      inv.issue_date,
      inv.due_date,
      inv.issuer_nif,
      inv.payer_name,
      inv.payer_nif,
      inv.taxable_base.toFixed(2),
      inv.vat_amount.toFixed(2),
      inv.total_amount.toFixed(2),
      inv.paid_amount.toFixed(2),
      inv.pending_amount.toFixed(2),
      inv.rectifies_invoice_number || '',
      inv.rectification_reason || '',
      inv.is_test_mode ? 'SI' : 'NO',
      inv.external_sync_status,
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  return [headers.join(';'), ...rows].join('\n');
}

/**
 * Exportación CSV de líneas conciliadas servicio <-> factura (Art. 30 CCom).
 */
export function buildInvoiceLinesCsvExport(invoices: CarrierInvoice[]): string {
  const headers = [
    'NumeroFactura',
    'FechaEmision',
    'TipoServicio',
    'ReferenciaServicio',
    'Categoria',
    'Descripcion',
    'Cantidad',
    'PrecioUnitario',
    'DescuentoPct',
    'TipoIVA',
    'BaseImponible',
    'CuotaIVA',
    'TotalLinea',
  ];

  const rows: string[] = [];
  for (const inv of invoices) {
    for (const line of inv.lines || []) {
      rows.push(
        [
          inv.invoice_number,
          inv.issue_date,
          line.service_type || '',
          line.service_reference || '',
          line.category,
          line.description,
          Number(line.quantity).toFixed(3),
          Number(line.unit_price).toFixed(2),
          Number(line.discount_pct || 0).toFixed(2),
          Number(line.vat_rate).toFixed(2),
          Number(line.taxable_base).toFixed(2),
          Number(line.vat_amount).toFixed(2),
          Number(line.line_total).toFixed(2),
        ]
          .map(escapeCsvCell)
          .join(';')
      );
    }
  }

  return [headers.join(';'), ...rows].join('\n');
}

/**
 * Exportación CSV del libro inmutable de cobros, devoluciones y ajustes (Art. 30 CCom).
 */
export function buildPaymentsCsvExport(invoices: CarrierInvoice[]): string {
  const headers = [
    'NumeroFactura',
    'ClientePagador',
    'ClienteNIF',
    'TipoMovimiento',
    'FechaMovimiento',
    'Importe',
    'Metodo',
    'Referencia',
    'EvidenciaNota',
    'ModoPrueba',
    'RegistradoPor',
  ];

  const rows: string[] = [];
  for (const inv of invoices) {
    for (const pay of inv.payments || []) {
      rows.push(
        [
          inv.invoice_number,
          inv.payer_name,
          inv.payer_nif,
          pay.entry_type,
          pay.payment_date,
          Number(pay.amount).toFixed(2),
          pay.method,
          pay.reference || '',
          pay.evidence_note || '',
          pay.is_test_mode ? 'SI' : 'NO',
          pay.created_by_email || '',
        ]
          .map(escapeCsvCell)
          .join(';')
      );
    }
  }

  return [headers.join(';'), ...rows].join('\n');
}

export interface ConservationManifest {
  schema_version: 'resigest-carrier-billing-archive-v1';
  legal_basis: string;
  minimum_retention_years: 6;
  generated_at: string;
  company_name: string;
  company_nif: string;
  summary: {
    total_invoices: number;
    rectificative_count: number;
    test_mode_count: number;
    synced_external_count: number;
    total_taxable_base: number;
    total_vat: number;
    total_amount: number;
    total_paid: number;
    total_pending: number;
  };
  integrity_fingerprint: string;
  invoices: Array<{
    invoice_number: string;
    invoice_type: string;
    invoice_status: string;
    collection_status: string;
    issue_date: string;
    due_date: string;
    payer_nif: string;
    total_amount: number;
    paid_amount: number;
    pending_amount: number;
    is_test_mode: boolean;
    external_provider: string | null;
    external_invoice_id: string | null;
    external_sync_status: string;
    rectifies_invoice_number: string | null;
  }>;
}

/**
 * Huella determinista FNV-1a 64-bit hexadecimal (síncrona, compatible navegador/Node)
 * para verificar integridad del manifiesto de conservación sin dependencias externas.
 */
function computeDeterministicFingerprint(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (code + i) & 0xff;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * Construye el manifiesto JSON de conservación mercantil (>= 6 años, Art. 30 CCom).
 */
export function buildConservationManifest(params: {
  companyName: string;
  companyNif: string;
  invoices: CarrierInvoice[];
  generatedAtIso?: string;
}): ConservationManifest {
  const generatedAt = params.generatedAtIso || new Date().toISOString();
  const invoicesSummary = params.invoices.map((inv) => ({
    invoice_number: inv.invoice_number,
    invoice_type: inv.invoice_type,
    invoice_status: inv.invoice_status,
    collection_status: inv.collection_status,
    issue_date: inv.issue_date,
    due_date: inv.due_date,
    payer_nif: inv.payer_nif,
    total_amount: roundCurrency(Number(inv.total_amount)),
    paid_amount: roundCurrency(Number(inv.paid_amount)),
    pending_amount: roundCurrency(Number(inv.pending_amount)),
    is_test_mode: Boolean(inv.is_test_mode),
    external_provider: inv.external_provider || null,
    external_invoice_id: inv.external_invoice_id || null,
    external_sync_status: inv.external_sync_status,
    rectifies_invoice_number: inv.rectifies_invoice_number || null,
  }));

  const summary = {
    total_invoices: params.invoices.length,
    rectificative_count: params.invoices.filter((i) => i.invoice_type === 'rectificativa').length,
    test_mode_count: params.invoices.filter((i) => i.is_test_mode).length,
    synced_external_count: params.invoices.filter((i) => i.external_sync_status === 'enviada').length,
    total_taxable_base: roundCurrency(
      params.invoices.reduce((acc, i) => acc + Number(i.taxable_base || 0), 0)
    ),
    total_vat: roundCurrency(params.invoices.reduce((acc, i) => acc + Number(i.vat_amount || 0), 0)),
    total_amount: roundCurrency(
      params.invoices.reduce((acc, i) => acc + Number(i.total_amount || 0), 0)
    ),
    total_paid: roundCurrency(params.invoices.reduce((acc, i) => acc + Number(i.paid_amount || 0), 0)),
    total_pending: roundCurrency(
      params.invoices.reduce((acc, i) => acc + Number(i.pending_amount || 0), 0)
    ),
  };

  const canonical = JSON.stringify({
    company_nif: params.companyNif.trim().toUpperCase(),
    summary,
    invoices: invoicesSummary,
  });

  return {
    schema_version: 'resigest-carrier-billing-archive-v1',
    legal_basis: 'Art. 30 Código de Comercio (conservación mínima 6 años) · RD 1619/2012',
    minimum_retention_years: 6,
    generated_at: generatedAt,
    company_name: params.companyName.trim(),
    company_nif: params.companyNif.trim().toUpperCase(),
    summary,
    integrity_fingerprint: computeDeterministicFingerprint(canonical),
    invoices: invoicesSummary,
  };
}

export interface HoldedCarrierInvoicePayload {
  contactName: string;
  contactCode: string;
  contactAddress?: string;
  date: number;
  dueDate: number;
  desc: string;
  notes: string;
  approveDoc: boolean;
  items: Array<{
    name: string;
    desc: string;
    units: number;
    subtotal: number;
    discount: number;
    tax: number;
  }>;
  customFields: Array<{ field: string; value: string }>;
}

/**
 * Fase 2B: Transforma una CarrierInvoice de ResiGest 360 al formato oficial de Holded Invoicing v1.
 * Por seguridad normativa (SIF / VERI*FACTU), approveDoc es false por defecto para revisión humana en Holded.
 */
export function buildHoldedPayloadFromCarrierInvoice(
  invoice: CarrierInvoice,
  options?: { approveDoc?: boolean }
): HoldedCarrierInvoicePayload {
  const issueSec = Math.floor(new Date(`${invoice.issue_date}T00:00:00Z`).getTime() / 1000);
  const dueSec = Math.floor(new Date(`${invoice.due_date}T00:00:00Z`).getTime() / 1000);

  const items = (invoice.lines || []).map((line) => ({
    name: line.service_reference ? `Servicio ${line.service_reference}` : 'Servicio de transporte',
    desc: line.description,
    units: Number(line.quantity) || 1,
    subtotal: roundCurrency(Number(line.unit_price) || 0),
    discount: roundCurrency(Number(line.discount_pct) || 0),
    tax: roundCurrency(Number(line.vat_rate) || 0),
  }));

  if (items.length === 0) {
    items.push({
      name: `Transporte ${invoice.invoice_number}`,
      desc: invoice.notes || 'Servicios de transporte de residuos',
      units: 1,
      subtotal: roundCurrency(Number(invoice.taxable_base) || 0),
      discount: 0,
      tax:
        Number(invoice.taxable_base) > 0
          ? roundCurrency((Number(invoice.vat_amount) / Number(invoice.taxable_base)) * 100)
          : 21,
    });
  }

  const descPrefix =
    invoice.invoice_type === 'rectificativa'
      ? `Rectificativa de ${invoice.rectifies_invoice_number || ''} (${invoice.rectification_reason || ''})`
      : invoice.invoice_type === 'recapitulativa_mensual'
        ? `Factura recapitulativa mensual ${invoice.period_month || ''}`
        : `Factura de transporte ${invoice.invoice_number}`;

  const notesParts = [
    `Referencia ResiGest 360: ${invoice.invoice_number}`,
    invoice.is_test_mode ? 'ORIGEN: MODO PRUEBA (NO FISCAL)' : null,
    invoice.rectifies_invoice_number ? `Rectifica a: ${invoice.rectifies_invoice_number}` : null,
    invoice.notes || null,
  ].filter(Boolean);

  return {
    contactName: invoice.payer_name.trim(),
    contactCode: invoice.payer_nif.trim().toUpperCase(),
    ...(invoice.payer_address ? { contactAddress: invoice.payer_address.trim() } : {}),
    date: Number.isFinite(issueSec) ? issueSec : Math.floor(Date.now() / 1000),
    dueDate: Number.isFinite(dueSec) ? dueSec : Math.floor(Date.now() / 1000),
    desc: descPrefix.trim(),
    notes: notesParts.join(' · '),
    approveDoc: Boolean(options?.approveDoc ?? false),
    items,
    customFields: [
      { field: 'resigest_invoice_number', value: invoice.invoice_number },
      { field: 'resigest_invoice_type', value: invoice.invoice_type },
      ...(invoice.idempotency_key
        ? [{ field: 'resigest_idempotency_key', value: invoice.idempotency_key }]
        : []),
    ],
  };
}
