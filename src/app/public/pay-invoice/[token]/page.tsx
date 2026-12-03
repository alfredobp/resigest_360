'use client';

// ==============================================================================
// RESIGEST 360 - PASARELA ALOJADA DE PRUEBA (SANDBOX FASE 2C)
// Sin custodia de fondos (PSD2) · Cero tarjetas reales solicitadas/almacenadas (PCI-DSS)
// Permite simular cobro total, cobro parcial, fallo bancario y devolución con
// conciliación inmediata e idempotencia sobre carrier_invoices.
// ==============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  ShieldCheck,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Building2,
  XCircle,
  RefreshCw,
} from 'lucide-react';
import carrierPaymentGatewayService from '@/services/carrierPaymentGatewayService';
import { generateIdempotencyKey } from '@/lib/draftStorage';
import type {
  PublicInvoicePaymentSummary,
  SandboxPaymentAction,
} from '@/types/carrierBilling';

function formatEuro(val: number): string {
  return `${(Number(val) || 0).toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

export default function PublicSandboxPayInvoicePage() {
  const params = useParams<{ token: string }>();
  const token = String(params?.token || '');

  const [summary, setSummary] = useState<PublicInvoicePaymentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<SandboxPaymentAction | null>(null);
  const [partialAmount, setPartialAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'tarjeta_externa' | 'domiciliacion'>(
    'tarjeta_externa'
  );
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      setLoadError(null);
      const data = await carrierPaymentGatewayService.getPublicSummary(token);
      setSummary(data);
      const suggestedHalf = Math.max(0.01, Number((data.invoice.pending_amount / 2).toFixed(2)));
      setPartialAmount(String(suggestedHalf));
    } catch (err: any) {
      setLoadError(err?.message || 'Enlace de pago no disponible.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const runSimulation = async (action: SandboxPaymentAction) => {
    if (!token || busyAction) return;
    try {
      setBusyAction(action);
      setFeedback(null);
      const parsedPartial =
        action === 'simular_cobro_parcial' ? Number(partialAmount) : undefined;
      const result = await carrierPaymentGatewayService.executeSandboxAction({
        token,
        action,
        partialAmount: parsedPartial,
        method: paymentMethod,
        eventId: generateIdempotencyKey('simevt'),
      });
      setSummary(result.summary);
      if (result.summary.invoice.pending_amount > 0) {
        const nextHalf = Math.max(
          0.01,
          Number((result.summary.invoice.pending_amount / 2).toFixed(2))
        );
        setPartialAmount(String(nextHalf));
      }
      setFeedback({
        tone: action === 'simular_fallo' ? 'warning' : 'success',
        text: result.message,
      });
    } catch (err: any) {
      setFeedback({
        tone: 'error',
        text: err?.message || 'Error al ejecutar la simulación.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2 max-w-md w-full shadow-sm">
          <RefreshCw className="w-6 h-6 text-brand-600 animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Cargando pasarela segura de prueba...
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !summary) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-8 text-center space-y-3 max-w-md w-full shadow-sm">
          <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Enlace de cobro no disponible
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {loadError || 'Verifica que el enlace sea correcto o solicita uno nuevo al emisor.'}
          </p>
        </div>
      </div>
    );
  }

  const inv = summary.invoice;
  const isPaid = inv.pending_amount <= 0.005;
  const isDisabledLink = summary.status === 'cancelado' || summary.status === 'expirado';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4">
      <div className="max-w-2xl mx-auto space-y-5">
        {/* BANNER OBLIGATORIO DE MODO PRUEBA Y NO CUSTODIA */}
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 dark:bg-amber-950/40 p-4 flex items-start gap-3 shadow-xs">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-950 dark:text-amber-100 space-y-1">
            <p className="font-extrabold uppercase tracking-wider">
              Entorno de Pruebas (Sandbox Fase 2C) · Cero Cargos Reales
            </p>
            <p>
              Esta pasarela simula liquidación directa en la cuenta del transportista{' '}
              <strong>sin custodia de fondos por ResiGest 360 (PSD2)</strong> y{' '}
              <strong>sin solicitar ni almacenar tarjetas reales (PCI-DSS)</strong>.
            </p>
          </div>
        </div>

        {/* FICHA DE LA FACTURA */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">
                <CreditCard className="w-3.5 h-3.5" />
                Pasarela B2B Transporte · Modo Prueba
              </span>
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white font-mono">
                {inv.invoice_number}
              </h1>
              <p className="text-xs text-slate-500">
                Emisión: {inv.issue_date} · Vencimiento: <strong>{inv.due_date}</strong>
              </p>
            </div>
            <div className="text-right">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                Pendiente de pago
              </span>
              <p
                className={`text-2xl font-extrabold font-mono ${
                  isPaid
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {formatEuro(inv.pending_amount)}
              </p>
              <p className="text-[11px] text-slate-500">
                Total factura: {formatEuro(inv.total_amount)} · Cobrado: {formatEuro(inv.paid_amount)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-1">
              <span className="font-bold uppercase text-[10px] tracking-wider text-slate-400 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5" /> Beneficiario directo (Transportista)
              </span>
              <p className="font-bold text-slate-900 dark:text-white">{inv.issuer_name}</p>
              <p className="text-slate-500 font-mono">NIF: {inv.issuer_nif}</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-1">
              <span className="font-bold uppercase text-[10px] tracking-wider text-slate-400">
                Cliente pagador
              </span>
              <p className="font-bold text-slate-900 dark:text-white">{inv.payer_name}</p>
              <p className="text-slate-500 font-mono">NIF: {inv.payer_nif}</p>
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-xl p-3.5 text-xs font-medium flex items-start gap-2 border ${
                feedback.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200'
                  : feedback.tone === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-200'
                    : 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-200'
              }`}
            >
              {feedback.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {summary.last_error && !feedback && (
            <div className="rounded-xl p-3.5 text-xs bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200">
              <strong>Último intento rechazado:</strong> {summary.last_error}
            </div>
          )}

          {isDisabledLink ? (
            <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-4 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
              Este enlace de pago se encuentra <strong>{summary.status}</strong>. Solicita un nuevo enlace desde Facturación y Cobros si deseas continuar.
            </div>
          ) : (
            <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Método simulado de liquidación
                </span>
                <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('tarjeta_externa')}
                    className={`min-h-[36px] px-3 rounded-lg font-semibold cursor-pointer ${
                      paymentMethod === 'tarjeta_externa'
                        ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Tarjeta corporativa (Test)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('domiciliacion')}
                    className={`min-h-[36px] px-3 rounded-lg font-semibold cursor-pointer ${
                      paymentMethod === 'domiciliacion'
                        ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Adeudo SEPA B2B (Test)
                  </button>
                </div>
              </div>

              {!isPaid && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => runSimulation('simular_cobro_total')}
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {busyAction === 'simular_cobro_total'
                      ? 'Procesando pago de prueba...'
                      : `Simular cobro aprobado (${formatEuro(
                          Math.min(summary.amount, inv.pending_amount)
                        )})`}
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => runSimulation('simular_fallo')}
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 disabled:opacity-50 text-amber-900 dark:text-amber-200 text-xs font-bold cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    {busyAction === 'simular_fallo'
                      ? 'Simulando rechazo...'
                      : 'Simular rechazo bancario (sin cobro)'}
                  </button>
                </div>
              )}

              {!isPaid && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <label
                      htmlFor="sandbox_partial_amount"
                      className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Importe para simular cobro parcial (€)
                    </label>
                    <input
                      id="sandbox_partial_amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={inv.pending_amount}
                      value={partialAmount}
                      onChange={(e) => setPartialAmount(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => runSimulation('simular_cobro_parcial')}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    <CreditCard className="w-4 h-4" />
                    Simular pago parcial
                  </button>
                </div>
              )}

              {inv.paid_amount > 0 && (
                <div className="pt-2 flex items-center justify-between flex-wrap gap-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs text-slate-500">
                    Prueba de reversión / contracargo trazable sobre lo cobrado ({formatEuro(inv.paid_amount)}):
                  </span>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => runSimulation('simular_devolucion')}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 disabled:opacity-50 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Simular devolución / contracargo
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Al volver a la pestaña de <strong>Facturación y Cobros</strong> en ResiGest 360, el saldo y los KPIs se actualizan automáticamente.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
