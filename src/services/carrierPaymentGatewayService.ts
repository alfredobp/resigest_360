// ==============================================================================
// RESIGEST 360 - SERVICIO DE PASARELA DE PAGO DE TRANSPORTE (FASE 2C - PRUEBAS)
// Aislamiento multi-tenancy estricto por company_id + proxy de creación de enlaces
// Stripe Test / Sandbox Simulado sin custodia de fondos ni almacenamiento de tarjetas.
// ==============================================================================

import { createClient } from '@/lib/supabase/client';
import { getActiveCompanyCookie } from '@/services/tenantContextService';
import type {
  CarrierPaymentLink,
  CreatePaymentLinkInput,
  PaymentMethodType,
  PublicInvoicePaymentSummary,
  SandboxPaymentAction,
} from '@/types/carrierBilling';

const supabase = createClient();

async function requireUser() {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new Error('Usuario no autenticado');
  }
  return user;
}

function resolveCompanyId(explicitCompanyId?: number | null): number {
  const cid = explicitCompanyId ?? getActiveCompanyCookie();
  if (!cid || !Number.isInteger(cid) || cid <= 0) {
    throw new Error('Selecciona una empresa activa para gestionar enlaces de pago.');
  }
  return cid;
}

export const carrierPaymentGatewayService = {
  /**
   * Lista los enlaces de cobro de la empresa activa (opcionalmente filtrados por factura).
   */
  async getPaymentLinks(
    companyId?: number | null,
    invoiceId?: number
  ): Promise<CarrierPaymentLink[]> {
    await requireUser();
    const scopedCompanyId = resolveCompanyId(companyId);

    let query = supabase
      .from('carrier_payment_links')
      .select('*')
      .eq('company_id', scopedCompanyId)
      .order('created_at', { ascending: false });

    if (invoiceId) {
      query = query.eq('invoice_id', invoiceId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Error al obtener enlaces de pago: ${error.message}`);
    }
    return (data || []) as CarrierPaymentLink[];
  },

  /**
   * Crea un enlace de cobro en Modo Prueba (Stripe Checkout Test o Sandbox Simulado)
   * a través del endpoint autenticado en servidor.
   */
  async createPaymentLink(input: CreatePaymentLinkInput): Promise<CarrierPaymentLink> {
    await requireUser();
    const res = await fetch('/api/carrier-billing/payment-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'No se pudo generar el enlace de pago de prueba.');
    }
    return payload.paymentLink as CarrierPaymentLink;
  },

  /**
   * Cancela un enlace de pago activo en la empresa actual.
   */
  async cancelPaymentLink(
    linkId: number,
    companyId?: number | null
  ): Promise<CarrierPaymentLink> {
    await requireUser();
    const scopedCompanyId = resolveCompanyId(companyId);

    const { data: existing, error: fetchErr } = await supabase
      .from('carrier_payment_links')
      .select('*')
      .eq('id', linkId)
      .eq('company_id', scopedCompanyId)
      .maybeSingle();

    if (fetchErr || !existing) {
      throw new Error('Enlace de pago no encontrado o sin acceso en la empresa activa.');
    }
    if (existing.status !== 'activo' && existing.status !== 'fallido') {
      throw new Error(
        `Solo se pueden cancelar enlaces activos o con intento fallido (estado actual: ${existing.status}).`
      );
    }

    const now = new Date().toISOString();
    const { data: updated, error: updateErr } = await supabase
      .from('carrier_payment_links')
      .update({ status: 'cancelado', updated_at: now })
      .eq('id', linkId)
      .eq('company_id', scopedCompanyId)
      .select()
      .single();

    if (updateErr) {
      throw new Error(`Error al cancelar el enlace de pago: ${updateErr.message}`);
    }
    return updated as CarrierPaymentLink;
  },

  /**
   * Obtiene el resumen público sanitizado de un enlace de pago para la pasarela alojada.
   */
  async getPublicSummary(token: string): Promise<PublicInvoicePaymentSummary> {
    const res = await fetch(`/api/public/pay-invoice?token=${encodeURIComponent(token)}`);
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'Enlace de pago no disponible o caducado.');
    }
    return payload as PublicInvoicePaymentSummary;
  },

  /**
   * Ejecuta una acción del Simulador Sandbox de Prueba (pago total, parcial, fallo o devolución)
   * sin procesar tarjetas reales.
   */
  async executeSandboxAction(params: {
    token: string;
    action: SandboxPaymentAction;
    partialAmount?: number;
    method?: Extract<PaymentMethodType, 'tarjeta_externa' | 'domiciliacion'>;
    eventId?: string;
  }): Promise<{
    summary: PublicInvoicePaymentSummary;
    message: string;
    idempotent?: boolean;
  }> {
    const res = await fetch('/api/public/pay-invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || 'No se pudo ejecutar la simulación de pasarela.');
    }
    return payload;
  },
};

export default carrierPaymentGatewayService;
