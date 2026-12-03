// ==============================================================================
// RESIGEST 360 - SERVICIO DE FACTURACIÓN Y COBROS PARA TRANSPORTISTAS (FASE 2A)
// Aislamiento multi-tenant estricto, anti-doble-facturación, idempotencia,
// rectificaciones trazables y libro inmutable de cobros/devoluciones.
// ==============================================================================

import { createClient } from '@/lib/supabase/client';
import { applyTenantScope, getActiveCompanyCookie } from '@/services/tenantContextService';
import { auditService } from '@/services/auditService';
import { holdedService } from '@/services/holdedService';
import {
  buildHoldedPayloadFromCarrierInvoice,
  calculateBillingTotals,
  calculateLineTotals,
  computeDueDate,
  containsSensitivePaymentSecrets,
  DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS,
  deriveCollectionStatus,
  roundCurrency,
  validateInvoiceGrouping,
  validatePaymentTermsDays,
  validateServiceBillingInput,
  validateTariffInput,
} from '@/lib/validations/carrierBilling';
import type {
  BillingConceptItem,
  CarrierInvoice,
  CarrierInvoiceLine,
  CarrierInvoicePayment,
  CarrierServiceBilling,
  CarrierServiceBillingInput,
  CarrierTariff,
  CarrierTariffInput,
  CreateCarrierInvoiceInput,
  ExternalInvoiceSyncStatus,
  RecordPaymentInput,
  RectifyCarrierInvoiceInput,
} from '@/types/carrierBilling';

const supabase = createClient();

async function requireUser() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Usuario no autenticado');
  }
  return user;
}

function resolveCompanyId(explicit?: number | null): number {
  const id = explicit ?? getActiveCompanyCookie();
  if (!id || !Number.isInteger(id) || id <= 0) {
    throw new Error('Selecciona una empresa activa para operar con facturación y cobros.');
  }
  return id;
}

export const carrierBillingService = {
  // ============================================================================
  // 1. CLIENTES Y TARIFAS (carrier_tariffs)
  // ============================================================================

  async getTariffs(companyId?: number | null): Promise<CarrierTariff[]> {
    const user = await requireUser();
    const scopedCompanyId = companyId !== undefined ? companyId : getActiveCompanyCookie();

    const baseQuery = supabase.from('carrier_tariffs').select('*');
    const { data, error } = await applyTenantScope(baseQuery, user.id, scopedCompanyId)
      .order('active', { ascending: false })
      .order('payer_name', { ascending: true });

    if (error) {
      throw new Error(`Error al obtener tarifas de transporte: ${error.message}`);
    }
    return (data || []) as CarrierTariff[];
  },

  async createTariff(input: CarrierTariffInput): Promise<CarrierTariff> {
    const user = await requireUser();
    const companyId = resolveCompanyId(input.company_id);

    const errors = validateTariffInput(input);
    if (errors.length > 0) {
      throw new Error(errors[0]);
    }

    const now = new Date().toISOString();
    const payload = {
      user_id: user.id,
      company_id: companyId,
      payer_company_id: input.payer_company_id ?? null,
      payer_name: input.payer_name.trim(),
      payer_nif: input.payer_nif.trim().toUpperCase(),
      payer_address: input.payer_address?.trim() || null,
      payer_email: input.payer_email?.trim() || null,
      name: input.name.trim(),
      unit: input.unit,
      unit_price: roundCurrency(input.unit_price),
      vat_rate: roundCurrency(input.vat_rate),
      payment_terms_days: input.payment_terms_days ?? DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS,
      valid_from: input.valid_from,
      valid_to: input.valid_to || null,
      notes: input.notes?.trim() || null,
      active: input.active ?? true,
      created_at: now,
      updated_at: now,
    };

    const { data, error } = await supabase
      .from('carrier_tariffs')
      .insert(payload)
      .select()
      .single();

    if (error) {
      throw new Error(`Error al crear tarifa: ${error.message}`);
    }
    return data as CarrierTariff;
  },

  async deleteTariff(id: number, companyId?: number | null): Promise<void> {
    const user = await requireUser();
    const scopedCompanyId = companyId !== undefined ? companyId : getActiveCompanyCookie();

    const baseQuery = supabase.from('carrier_tariffs').delete().eq('id', id);
    const { error } = await applyTenantScope(baseQuery, user.id, scopedCompanyId);
    if (error) {
      throw new Error(`Error al eliminar tarifa: ${error.message}`);
    }
  },

  // ============================================================================
  // 2. VALORACIÓN DE SERVICIOS (carrier_service_billings)
  // ============================================================================

  async getServiceBillings(companyId?: number | null): Promise<CarrierServiceBilling[]> {
    const user = await requireUser();
    const scopedCompanyId = companyId !== undefined ? companyId : getActiveCompanyCookie();

    const baseQuery = supabase.from('carrier_service_billings').select('*');
    const { data, error } = await applyTenantScope(baseQuery, user.id, scopedCompanyId)
      .order('service_date', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      throw new Error(`Error al obtener servicios valorados: ${error.message}`);
    }
    return (data || []) as CarrierServiceBilling[];
  },

  async saveServiceBilling(input: CarrierServiceBillingInput): Promise<CarrierServiceBilling> {
    const user = await requireUser();
    const companyId = resolveCompanyId(input.company_id);

    const errors = validateServiceBillingInput(input);
    if (errors.length > 0) {
      throw new Error(errors[0]);
    }

    // Comprobar si ya existe valoración para ese servicio en la empresa (bloqueo anti-doble-facturación)
    const { data: existing } = await supabase
      .from('carrier_service_billings')
      .select('*')
      .eq('company_id', companyId)
      .eq('service_type', input.service_type)
      .eq('service_id', input.service_id)
      .maybeSingle();

    if (existing && (existing.active_invoice_id || existing.billing_status === 'facturada')) {
      throw new Error(
        `El servicio ${input.service_reference} ya está incluido en una factura activa y no puede modificarse ni facturarse de nuevo.`
      );
    }

    const totals = calculateBillingTotals(input.concepts);
    const now = new Date().toISOString();

    const payload = {
      user_id: user.id,
      company_id: companyId,
      service_type: input.service_type,
      service_id: input.service_id,
      service_reference: input.service_reference.trim(),
      service_date: input.service_date,
      transport_status: input.transport_status,
      document_status: input.document_status,
      billing_status: 'lista_para_facturar' as const,
      payer_company_id: input.payer_company_id ?? null,
      payer_name: input.payer_name.trim(),
      payer_nif: input.payer_nif.trim().toUpperCase(),
      payer_address: input.payer_address?.trim() || null,
      tariff_id: input.tariff_id ?? null,
      concepts: input.concepts,
      taxable_base: totals.taxable_base,
      vat_amount: totals.vat_amount,
      total_amount: totals.total_amount,
      payment_terms_days: input.payment_terms_days ?? DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS,
      notes: input.notes?.trim() || null,
      updated_at: now,
    };

    if (existing?.id) {
      const updateQuery = supabase
        .from('carrier_service_billings')
        .update(payload)
        .eq('id', existing.id);
      const { data, error } = await applyTenantScope(updateQuery, user.id, companyId)
        .select()
        .single();
      if (error) {
        throw new Error(`Error al actualizar valoración del servicio: ${error.message}`);
      }
      return data as CarrierServiceBilling;
    }

    const { data, error } = await supabase
      .from('carrier_service_billings')
      .insert({ ...payload, created_at: now })
      .select()
      .single();

    if (error) {
      throw new Error(`Error al guardar valoración del servicio: ${error.message}`);
    }
    return data as CarrierServiceBilling;
  },

  // ============================================================================
  // 3. FACTURAS (BORRADORES, EMISIÓN REVISADA, AGRUPACIÓN Y RECTIFICATIVAS)
  // ============================================================================

  async getNextInvoiceNumber(
    companyId: number,
    series: 'F' | 'R' = 'F',
    year = new Date().getFullYear()
  ): Promise<string> {
    const prefix = `${series}-${year}-`;
    const { data } = await supabase
      .from('carrier_invoices')
      .select('invoice_number')
      .eq('company_id', companyId)
      .ilike('invoice_number', `${prefix}%`)
      .order('id', { ascending: false })
      .limit(50);

    let maxSeq = 0;
    for (const row of data || []) {
      const m = String(row.invoice_number || '').match(/(\d+)$/);
      if (m) {
        const parsed = parseInt(m[1], 10);
        if (!Number.isNaN(parsed) && parsed > maxSeq) maxSeq = parsed;
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(5, '0')}`;
  },

  async getInvoices(companyId?: number | null): Promise<CarrierInvoice[]> {
    const user = await requireUser();
    const scopedCompanyId = companyId !== undefined ? companyId : getActiveCompanyCookie();

    const baseQuery = supabase
      .from('carrier_invoices')
      .select('*, lines:carrier_invoice_lines(*), payments:carrier_invoice_payments(*)');

    const { data, error } = await applyTenantScope(baseQuery, user.id, scopedCompanyId)
      .order('issue_date', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      throw new Error(`Error al obtener facturas de transporte: ${error.message}`);
    }

    const todayIso = new Date().toISOString().split('T')[0];
    return ((data || []) as CarrierInvoice[]).map((inv) => {
      const derived = deriveCollectionStatus({
        invoiceStatus: inv.invoice_status,
        totalAmount: Number(inv.total_amount),
        payments: inv.payments || [],
        dueDate: inv.due_date,
        todayIso,
      });
      return {
        ...inv,
        taxable_base: roundCurrency(Number(inv.taxable_base)),
        vat_amount: roundCurrency(Number(inv.vat_amount)),
        total_amount: roundCurrency(Number(inv.total_amount)),
        paid_amount: derived.paidAmount,
        pending_amount: derived.pendingAmount,
        collection_status: derived.collectionStatus,
      };
    });
  },

  async createInvoiceDraft(input: CreateCarrierInvoiceInput): Promise<CarrierInvoice> {
    const user = await requireUser();
    const companyId = resolveCompanyId(input.company_id);

    if (!input.issuer_name?.trim() || !input.issuer_nif?.trim()) {
      throw new Error('Faltan los datos fiscales del transportista emisor (razón social y NIF).');
    }

    // 1. Idempotencia: reintentar la misma petición devuelve la factura ya creada sin duplicar
    const idempotencyKey = input.idempotency_key?.trim() || undefined;
    if (idempotencyKey) {
      const { data: existingInv } = await supabase
        .from('carrier_invoices')
        .select('*, lines:carrier_invoice_lines(*), payments:carrier_invoice_payments(*)')
        .eq('company_id', companyId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      if (existingInv) {
        return existingInv as CarrierInvoice;
      }
    }

    const ids = Array.from(new Set(input.service_billing_ids || []));
    if (ids.length === 0) {
      throw new Error('Selecciona al menos un servicio pendiente de facturar.');
    }

    // 2. Cargar servicios estrictamente dentro del tenant
    const { data: billingsData, error: billingsErr } = await supabase
      .from('carrier_service_billings')
      .select('*')
      .eq('company_id', companyId)
      .in('id', ids);

    if (billingsErr) {
      throw new Error(`Error al consultar servicios a facturar: ${billingsErr.message}`);
    }

    const billings = (billingsData || []) as CarrierServiceBilling[];
    if (billings.length !== ids.length) {
      throw new Error('Uno o más servicios seleccionados no pertenecen a tu empresa o no existen.');
    }

    const invoiceType =
      input.invoice_type || (billings.length > 1 ? 'recapitulativa_mensual' : 'individual');
    const groupingCheck = validateInvoiceGrouping(billings, invoiceType);
    if (!groupingCheck.valid) {
      throw new Error(groupingCheck.error || 'Selección de servicios no válida para facturación.');
    }

    const paymentTerms =
      input.payment_terms_days ??
      billings[0].payment_terms_days ??
      DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS;
    const termsCheck = validatePaymentTermsDays(paymentTerms);
    if (!termsCheck.valid) {
      throw new Error(termsCheck.error);
    }

    const issueDate = input.issue_date || new Date().toISOString().split('T')[0];
    const dueDate = computeDueDate(issueDate, paymentTerms);
    const issueYear = parseInt(issueDate.slice(0, 4), 10) || new Date().getFullYear();
    const invoiceNumber = await this.getNextInvoiceNumber(companyId, 'F', issueYear);

    // 3. Construir líneas conciliadas con cada servicio
    const allConcepts: BillingConceptItem[] = [];
    const linesToInsert: Omit<CarrierInvoiceLine, 'id' | 'invoice_id'>[] = [];

    for (const billing of billings) {
      for (const concept of billing.concepts || []) {
        allConcepts.push(concept);
        const calc = calculateLineTotals(concept);
        linesToInsert.push({
          service_billing_id: billing.id,
          service_type: billing.service_type,
          service_id: billing.service_id,
          service_reference: billing.service_reference,
          category: concept.category,
          description: `[${billing.service_reference}] ${concept.description}`,
          quantity: concept.quantity,
          unit_price: roundCurrency(concept.unit_price),
          discount_pct: roundCurrency(concept.discount_pct || 0),
          vat_rate: roundCurrency(concept.vat_rate),
          taxable_base: calc.taxable_base,
          vat_amount: calc.vat_amount,
          line_total: calc.line_total,
        });
      }
    }

    const totals = calculateBillingTotals(allConcepts);
    const now = new Date().toISOString();

    let createdInvoice: CarrierInvoice | null = null;
    let invError: any = null;
    let candidateNumber = invoiceNumber;

    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) {
        candidateNumber = await this.getNextInvoiceNumber(companyId, 'F', issueYear);
      }
      const insertRes = await supabase
        .from('carrier_invoices')
        .insert({
          user_id: user.id,
          company_id: companyId,
          series: 'F',
          invoice_number: candidateNumber,
          invoice_type: invoiceType,
          invoice_status: 'borrador',
          collection_status: 'sin_facturar',
          issue_date: issueDate,
          due_date: dueDate,
          period_month: invoiceType === 'recapitulativa_mensual' ? groupingCheck.periodMonth || null : null,
          issuer_name: input.issuer_name.trim(),
          issuer_nif: input.issuer_nif.trim().toUpperCase(),
          issuer_address: input.issuer_address?.trim() || null,
          payer_company_id: billings[0].payer_company_id ?? null,
          payer_name: billings[0].payer_name,
          payer_nif: billings[0].payer_nif,
          payer_address: billings[0].payer_address || null,
          taxable_base: totals.taxable_base,
          vat_amount: totals.vat_amount,
          total_amount: totals.total_amount,
          paid_amount: 0,
          pending_amount: totals.total_amount,
          external_sync_status: 'no_enviada',
          is_test_mode: input.is_test_mode ?? true,
          idempotency_key: idempotencyKey || null,
          notes: input.notes?.trim() || null,
          created_at: now,
          updated_at: now,
        })
        .select()
        .single();

      createdInvoice = (insertRes.data as CarrierInvoice) || null;
      invError = insertRes.error;
      if (!invError && createdInvoice) break;
      if (invError?.code !== '23505') break;
    }

    if (invError || !createdInvoice) {
      throw new Error(`Error al crear borrador de factura: ${invError?.message || 'Error desconocido'}`);
    }

    // 4. Insertar líneas y bloquear los servicios contra doble facturación
    if (linesToInsert.length > 0) {
      const { error: linesErr } = await supabase.from('carrier_invoice_lines').insert(
        linesToInsert.map((l) => ({
          ...l,
          invoice_id: createdInvoice.id,
          company_id: companyId,
        }))
      );
      if (linesErr) {
        try {
          await supabase
            .from('carrier_invoices')
            .delete()
            .eq('id', createdInvoice.id)
            .eq('company_id', companyId);
        } catch {
          // Limpieza best-effort del borrador huérfano
        }
        throw new Error(`Error al guardar líneas de factura: ${linesErr.message}`);
      }
    }

    const { error: lockErr } = await supabase
      .from('carrier_service_billings')
      .update({
        active_invoice_id: createdInvoice.id,
        billing_status: 'en_borrador',
        updated_at: now,
      })
      .eq('company_id', companyId)
      .in('id', ids);

    if (lockErr) {
      try {
        await supabase
          .from('carrier_invoices')
          .delete()
          .eq('id', createdInvoice.id)
          .eq('company_id', companyId);
      } catch {
        // Limpieza best-effort del borrador huérfano
      }
      throw new Error(`Error al vincular servicios al borrador de factura: ${lockErr.message}`);
    }

    return {
      ...(createdInvoice as CarrierInvoice),
      lines: linesToInsert.map((l) => ({ ...l, invoice_id: createdInvoice.id })),
      payments: [],
    };
  },

  /**
   * Emisión con revisión humana obligatoria: borrador -> emitida (sin envío AEAT ni cargo real en modo prueba).
   */
  async issueInvoice(invoiceId: number, companyId?: number | null): Promise<CarrierInvoice> {
    const user = await requireUser();
    const scopedCompanyId = resolveCompanyId(companyId);

    const { data: invoice, error: fetchErr } = await supabase
      .from('carrier_invoices')
      .select('*')
      .eq('id', invoiceId)
      .eq('company_id', scopedCompanyId)
      .maybeSingle();

    if (fetchErr || !invoice) {
      throw new Error('Factura no encontrada o sin acceso en la empresa activa.');
    }
    if (invoice.invoice_status !== 'borrador') {
      throw new Error(`Solo se pueden emitir facturas en estado borrador (estado actual: ${invoice.invoice_status}).`);
    }

    const now = new Date().toISOString();
    const derived = deriveCollectionStatus({
      invoiceStatus: 'emitida',
      totalAmount: Number(invoice.total_amount),
      payments: [],
      dueDate: invoice.due_date,
      todayIso: now.split('T')[0],
    });

    const { data: updated, error: updateErr } = await supabase
      .from('carrier_invoices')
      .update({
        invoice_status: 'emitida',
        collection_status: derived.collectionStatus,
        pending_amount: derived.pendingAmount,
        human_reviewed_by: user.email || user.id,
        human_reviewed_at: now,
        updated_at: now,
      })
      .eq('id', invoiceId)
      .eq('company_id', scopedCompanyId)
      .select()
      .single();

    if (updateErr) {
      throw new Error(`Error al emitir la factura: ${updateErr.message}`);
    }

    await supabase
      .from('carrier_service_billings')
      .update({ billing_status: 'facturada', updated_at: now })
      .eq('company_id', scopedCompanyId)
      .eq('active_invoice_id', invoiceId);

    return updated as CarrierInvoice;
  },

  /**
   * Descarta/anula un borrador de factura y libera los servicios de transporte vinculados
   * de vuelta a estado 'lista_para_facturar' para poder editar importes o reagruparlos.
   */
  async cancelInvoiceDraft(invoiceId: number, companyId?: number | null): Promise<CarrierInvoice> {
    await requireUser();
    const scopedCompanyId = resolveCompanyId(companyId);

    const { data: invoice, error: fetchErr } = await supabase
      .from('carrier_invoices')
      .select('*')
      .eq('id', invoiceId)
      .eq('company_id', scopedCompanyId)
      .maybeSingle();

    if (fetchErr || !invoice) {
      throw new Error('Factura no encontrada o sin acceso en la empresa activa.');
    }
    if (invoice.invoice_status !== 'borrador') {
      throw new Error(
        `Solo se pueden descartar o anular facturas en estado borrador (estado actual: ${invoice.invoice_status}). Para facturas emitidas utiliza Emitir rectificativa.`
      );
    }

    const now = new Date().toISOString();
    const { data: updated, error: updateErr } = await supabase
      .from('carrier_invoices')
      .update({
        invoice_status: 'anulada',
        collection_status: 'sin_facturar',
        pending_amount: 0,
        updated_at: now,
      })
      .eq('id', invoiceId)
      .eq('company_id', scopedCompanyId)
      .select()
      .single();

    if (updateErr) {
      throw new Error(`Error al anular el borrador: ${updateErr.message}`);
    }

    await supabase
      .from('carrier_service_billings')
      .update({
        active_invoice_id: null,
        billing_status: 'lista_para_facturar',
        updated_at: now,
      })
      .eq('company_id', scopedCompanyId)
      .eq('active_invoice_id', invoiceId);

    return updated as CarrierInvoice;
  },

  /**
   * Emite una factura rectificativa trazable (serie R) conservando intacta la factura original.
   */
  async rectifyInvoice(
    input: RectifyCarrierInvoiceInput,
    companyId?: number | null
  ): Promise<CarrierInvoice> {
    const user = await requireUser();
    const scopedCompanyId = resolveCompanyId(companyId);

    const reason = (input.reason || '').trim();
    if (reason.length < 5) {
      throw new Error('Debes indicar un motivo descriptivo para emitir una factura rectificativa.');
    }

    if (input.idempotency_key?.trim()) {
      const { data: existingRect } = await supabase
        .from('carrier_invoices')
        .select('*, lines:carrier_invoice_lines(*)')
        .eq('company_id', scopedCompanyId)
        .eq('idempotency_key', input.idempotency_key.trim())
        .maybeSingle();
      if (existingRect) {
        return existingRect as CarrierInvoice;
      }
    }

    const { data: original, error: origErr } = await supabase
      .from('carrier_invoices')
      .select('*, lines:carrier_invoice_lines(*)')
      .eq('id', input.original_invoice_id)
      .eq('company_id', scopedCompanyId)
      .maybeSingle();

    if (origErr || !original) {
      throw new Error('Factura original no encontrada en la empresa activa.');
    }
    if (original.invoice_status !== 'emitida') {
      throw new Error('Solo se puede rectificar una factura previamente emitida.');
    }

    const issueDate = input.issue_date || new Date().toISOString().split('T')[0];
    const year = parseInt(issueDate.slice(0, 4), 10) || new Date().getFullYear();
    const rectNumber = await this.getNextInvoiceNumber(scopedCompanyId, 'R', year);

    const rectConcepts: BillingConceptItem[] =
      input.lines_override && input.lines_override.length > 0
        ? input.lines_override
        : ((original.lines || []) as CarrierInvoiceLine[]).map((l) => ({
            category: l.category,
            description: `Rectificación ${original.invoice_number}: ${l.description}`,
            unit: 'unidad',
            quantity: -Math.abs(Number(l.quantity) || 1),
            unit_price: Number(l.unit_price) || 0,
            discount_pct: Number(l.discount_pct) || 0,
            vat_rate: Number(l.vat_rate) || 0,
          }));

    const totals = calculateBillingTotals(rectConcepts);
    const now = new Date().toISOString();

    const { data: rectInvoice, error: rectErr } = await supabase
      .from('carrier_invoices')
      .insert({
        user_id: user.id,
        company_id: scopedCompanyId,
        series: 'R',
        invoice_number: rectNumber,
        invoice_type: 'rectificativa',
        invoice_status: 'emitida',
        collection_status: 'cobrada',
        issue_date: issueDate,
        due_date: issueDate,
        issuer_name: original.issuer_name,
        issuer_nif: original.issuer_nif,
        issuer_address: original.issuer_address,
        payer_company_id: original.payer_company_id,
        payer_name: original.payer_name,
        payer_nif: original.payer_nif,
        payer_address: original.payer_address,
        taxable_base: totals.taxable_base,
        vat_amount: totals.vat_amount,
        total_amount: totals.total_amount,
        paid_amount: 0,
        pending_amount: 0,
        rectifies_invoice_id: original.id,
        rectifies_invoice_number: original.invoice_number,
        rectification_reason: reason,
        external_sync_status: 'no_enviada',
        is_test_mode: original.is_test_mode ?? true,
        human_reviewed_by: user.email || user.id,
        human_reviewed_at: now,
        idempotency_key: input.idempotency_key?.trim() || null,
        created_at: now,
        updated_at: now,
      })
      .select()
      .single();

    if (rectErr || !rectInvoice) {
      throw new Error(`Error al emitir factura rectificativa: ${rectErr?.message || 'Error desconocido'}`);
    }

    const rectLines = rectConcepts.map((c) => {
      const calc = calculateLineTotals(c);
      return {
        invoice_id: rectInvoice.id,
        company_id: scopedCompanyId,
        category: c.category,
        description: c.description,
        quantity: c.quantity,
        unit_price: roundCurrency(c.unit_price),
        discount_pct: roundCurrency(c.discount_pct || 0),
        vat_rate: roundCurrency(c.vat_rate),
        taxable_base: calc.taxable_base,
        vat_amount: calc.vat_amount,
        line_total: calc.line_total,
      };
    });

    if (rectLines.length > 0) {
      await supabase.from('carrier_invoice_lines').insert(rectLines);
    }

    // Marcar original como 'rectificada' conservando todos sus datos e importes originales intactos
    await supabase
      .from('carrier_invoices')
      .update({ invoice_status: 'rectificada', updated_at: now })
      .eq('id', original.id)
      .eq('company_id', scopedCompanyId);

    return { ...(rectInvoice as CarrierInvoice), lines: rectLines };
  },

  /**
   * Registra el resultado de sincronización externa (Holded/SIF): un fallo queda
   * siempre en 'error' o 'rechazada', jamás marcado como enviado/aceptado.
   */
  async recordExternalSyncResult(
    invoiceId: number,
    result: {
      provider: 'holded';
      status: Exclude<ExternalInvoiceSyncStatus, 'no_enviada'>;
      externalInvoiceId?: string | null;
      errorMessage?: string | null;
    },
    companyId?: number | null
  ): Promise<CarrierInvoice> {
    await requireUser();
    const scopedCompanyId = resolveCompanyId(companyId);

    const safeStatus: ExternalInvoiceSyncStatus =
      result.errorMessage && result.status === 'enviada' ? 'error' : result.status;

    const { data, error } = await supabase
      .from('carrier_invoices')
      .update({
        external_provider: result.provider,
        external_invoice_id: safeStatus === 'enviada' ? result.externalInvoiceId || null : null,
        external_sync_status: safeStatus,
        external_sync_error: result.errorMessage || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', invoiceId)
      .eq('company_id', scopedCompanyId)
      .select()
      .single();

    if (error) {
      throw new Error(`Error al actualizar estado de sincronización externa: ${error.message}`);
    }
    return data as CarrierInvoice;
  },

  /**
   * Fase 2B: Sincroniza una factura o rectificativa con Holded como BORRADOR (approveDoc: false)
   * para revisión humana y emisión SIF/VERI*FACTU delegada.
   * - Nunca duplica si ya figura enviada con external_invoice_id.
   * - Bloquea envío en modo prueba salvo confirmación explícita de sandbox (allowTestModeSync).
   * - Cualquier fallo de red o API queda en external_sync_status='error', nunca en 'enviada'.
   */
  async syncInvoiceWithHolded(
    invoiceId: number,
    options?: {
      companyId?: number | null;
      allowTestModeSync?: boolean;
    }
  ): Promise<CarrierInvoice> {
    await requireUser();
    const scopedCompanyId = resolveCompanyId(options?.companyId);

    const { data: invoice, error: fetchErr } = await supabase
      .from('carrier_invoices')
      .select('*, lines:carrier_invoice_lines(*), payments:carrier_invoice_payments(*)')
      .eq('id', invoiceId)
      .eq('company_id', scopedCompanyId)
      .maybeSingle();

    if (fetchErr || !invoice) {
      throw new Error('Factura no encontrada en la empresa activa.');
    }

    const typedInvoice = invoice as CarrierInvoice;
    if (typedInvoice.invoice_status === 'borrador' || typedInvoice.invoice_status === 'anulada') {
      throw new Error('Revisa y emite primero la factura en ResiGest 360 antes de sincronizarla con Holded.');
    }
    if (typedInvoice.is_test_mode && !options?.allowTestModeSync) {
      throw new Error(
        'La factura está marcada en Modo Prueba. Confirma el envío a entorno sandbox de Holded para continuar.'
      );
    }
    if (typedInvoice.external_sync_status === 'enviada' && typedInvoice.external_invoice_id) {
      return typedInvoice;
    }

    const payload = buildHoldedPayloadFromCarrierInvoice(typedInvoice, { approveDoc: false });

    try {
      const response =
        typedInvoice.invoice_type === 'rectificativa'
          ? await holdedService.createCreditNote(payload as unknown as Record<string, unknown>)
          : await holdedService.createDraftInvoice(payload as unknown as Record<string, unknown>);

      const externalId = String(response?.id || response?.invoiceId || '').trim();
      if (!externalId) {
        throw new Error('Holded no devolvió un identificador válido para el documento creado.');
      }

      const updated = await this.recordExternalSyncResult(
        invoiceId,
        {
          provider: 'holded',
          status: 'enviada',
          externalInvoiceId: externalId,
        },
        scopedCompanyId
      );

      await auditService.logAction({
        company_id: scopedCompanyId,
        entidad: 'integracion_holded',
        entidad_id: invoiceId,
        accion: 'sincronizar_holded',
        detalles: {
          invoice_number: typedInvoice.invoice_number,
          invoice_type: typedInvoice.invoice_type,
          external_invoice_id: externalId,
          approve_doc: false,
          is_test_mode: typedInvoice.is_test_mode,
        },
      });

      return updated;
    } catch (err: any) {
      const message = err?.message || 'Error al sincronizar documento con Holded.';
      try {
        await this.recordExternalSyncResult(
          invoiceId,
          {
            provider: 'holded',
            status: 'error',
            errorMessage: message,
          },
          scopedCompanyId
        );
      } catch {
        // Preservar el error original si falla la persistencia del estado de error
      }
      throw new Error(message);
    }
  },

  // ============================================================================
  // 4. LIBRO DE COBROS, PAGOS PARCIALES Y DEVOLUCIONES (carrier_invoice_payments)
  // ============================================================================

  async recordPayment(
    input: RecordPaymentInput,
    companyId?: number | null
  ): Promise<{ payment: CarrierInvoicePayment; invoice: CarrierInvoice }> {
    const user = await requireUser();
    const scopedCompanyId = resolveCompanyId(companyId);

    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('El importe del movimiento de cobro debe ser mayor que cero.');
    }
    if (
      containsSensitivePaymentSecrets(input.reference) ||
      containsSensitivePaymentSecrets(input.evidence_note)
    ) {
      throw new Error('No se permite guardar números completos de tarjeta ni claves bancarias.');
    }

    const { data: invoice, error: invErr } = await supabase
      .from('carrier_invoices')
      .select('*')
      .eq('id', input.invoice_id)
      .eq('company_id', scopedCompanyId)
      .maybeSingle();

    if (invErr || !invoice) {
      throw new Error('Factura no encontrada en la empresa activa.');
    }
    if (invoice.invoice_status === 'borrador' || invoice.invoice_status === 'anulada') {
      throw new Error('No se pueden registrar cobros sobre una factura en borrador o anulada.');
    }
    if (invoice.invoice_type === 'rectificativa') {
      throw new Error('No se pueden registrar cobros directos sobre una factura rectificativa serie R.');
    }

    const now = new Date().toISOString();
    const { data: payment, error: payErr } = await supabase
      .from('carrier_invoice_payments')
      .insert({
        invoice_id: invoice.id,
        user_id: user.id,
        company_id: scopedCompanyId,
        entry_type: input.entry_type,
        payment_date: input.payment_date || now.split('T')[0],
        amount: roundCurrency(input.amount),
        method: input.method,
        reference: input.reference?.trim() || null,
        evidence_note: input.evidence_note?.trim() || null,
        is_test_mode: input.is_test_mode ?? invoice.is_test_mode ?? true,
        created_by_email: user.email || null,
        created_at: now,
      })
      .select()
      .single();

    if (payErr || !payment) {
      throw new Error(`Error al registrar movimiento de cobro: ${payErr?.message || 'Error desconocido'}`);
    }

    const { data: allPayments } = await supabase
      .from('carrier_invoice_payments')
      .select('entry_type, amount')
      .eq('invoice_id', invoice.id)
      .eq('company_id', scopedCompanyId);

    const derived = deriveCollectionStatus({
      invoiceStatus: invoice.invoice_status,
      totalAmount: Number(invoice.total_amount),
      payments: (allPayments || []) as Array<Pick<CarrierInvoicePayment, 'entry_type' | 'amount'>>,
      dueDate: invoice.due_date,
      todayIso: now.split('T')[0],
    });

    const { data: updatedInvoice, error: updErr } = await supabase
      .from('carrier_invoices')
      .update({
        paid_amount: derived.paidAmount,
        pending_amount: derived.pendingAmount,
        collection_status: derived.collectionStatus,
        updated_at: now,
      })
      .eq('id', invoice.id)
      .eq('company_id', scopedCompanyId)
      .select()
      .single();

    if (updErr) {
      throw new Error(`Error al actualizar saldo de factura: ${updErr.message}`);
    }

    return {
      payment: payment as CarrierInvoicePayment,
      invoice: updatedInvoice as CarrierInvoice,
    };
  },
};

export default carrierBillingService;
