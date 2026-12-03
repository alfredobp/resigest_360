'use client';

// ==============================================================================
// RESIGEST 360 - INICIO OPERATIVO DEL PERFIL TRANSPORTISTA (TR-02, TR-05, TR-07)
// Prioriza Nueva recogida, servicios del día y actuaciones pendientes accionables;
// relega las estadísticas de masas a una pestaña secundaria.
// ==============================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  Truck,
  QrCode,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Star,
  RefreshCw,
  BarChart3,
  LifeBuoy,
  ArrowRight,
  MapPin,
  Euro,
  Scale,
  Trash2,
} from 'lucide-react';
import { toast } from '@/context/ToastContext';
import { ConfirmModal } from '@/components/ui/modal/ConfirmModal';
import { decaService, filterVigenteServices } from '@/services/decaService';
import carrierFavoriteService, {
  type CarrierServiceFavorite,
} from '@/services/carrierFavoriteService';
import carrierBillingService from '@/services/carrierBillingService';
import type { DecaDocument } from '@/types/deca';
import type { CarrierInvoice, CarrierServiceBilling } from '@/types/carrierBilling';
import type {
  Company,
  FleetComplianceAlert,
  IdentificationDocument,
} from '@/types/wasteManagement';

interface CarrierOperationalHomeProps {
  activeCompany: Company | null;
  activeCompanyId: number | null;
  recentDIs: IdentificationDocument[];
  fleetAlerts: FleetComplianceAlert[];
  statisticsSection: React.ReactNode;
}

export default function CarrierOperationalHome({
  activeCompany,
  activeCompanyId,
  recentDIs,
  fleetAlerts,
  statisticsSection,
}: CarrierOperationalHomeProps) {
  const [viewTab, setViewTab] = useState<'operativa' | 'estadisticas'>('operativa');
  const [decas, setDecas] = useState<DecaDocument[]>([]);
  const [favorites, setFavorites] = useState<CarrierServiceFavorite[]>([]);
  const [invoices, setInvoices] = useState<CarrierInvoice[]>([]);
  const [serviceBillings, setServiceBillings] = useState<CarrierServiceBilling[]>([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [favoriteToDelete, setFavoriteToDelete] = useState<CarrierServiceFavorite | null>(null);
  const [deletingFavorite, setDeletingFavorite] = useState(false);
  const lastRefreshRef = useRef<number>(0);

  const handleConfirmDeleteFavorite = async () => {
    if (!favoriteToDelete || deletingFavorite) return;
    try {
      setDeletingFavorite(true);
      await carrierFavoriteService.delete(favoriteToDelete.id);
      setFavorites((prev) => prev.filter((f) => f.id !== favoriteToDelete.id));
      toast.success(`Favorito «${favoriteToDelete.nombre}» eliminado.`);
      setFavoriteToDelete(null);
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo eliminar el favorito.');
    } finally {
      setDeletingFavorite(false);
    }
  };

  const loadOperational = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoadingServices(true);
      const [decaList, favList, invList, billingList] = await Promise.all([
        decaService.getAll().catch(() => [] as DecaDocument[]),
        carrierFavoriteService.getAll(activeCompanyId).catch(() => [] as CarrierServiceFavorite[]),
        activeCompanyId
          ? carrierBillingService.getInvoices(activeCompanyId).catch(() => [] as CarrierInvoice[])
          : Promise.resolve([] as CarrierInvoice[]),
        activeCompanyId
          ? carrierBillingService.getServiceBillings(activeCompanyId).catch(() => [] as CarrierServiceBilling[])
          : Promise.resolve([] as CarrierServiceBilling[]),
      ]);
      lastRefreshRef.current = Date.now();
      setDecas(decaList);
      setFavorites(favList);
      setInvoices(invList);
      setServiceBillings(billingList);
    } finally {
      if (!silent) setLoadingServices(false);
    }
  }, [activeCompanyId]);

  useEffect(() => {
    loadOperational(false);
  }, [loadOperational]);

  // Refrescar contadores y estadísticas al volver a la pestaña (sin necesitar F5 tras finalizar un DeCA)
  useEffect(() => {
    const handleResume = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (Date.now() - lastRefreshRef.current < 3000) return;
      loadOperational(true);
    };
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    return () => {
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [loadOperational]);

  const { activeDecas, finishedDecas } = filterVigenteServices(decas);

  const transportMetrics = useMemo(() => {
    const finishedKg = finishedDecas.reduce((acc, d) => acc + (Number(d.peso_kg) || 0), 0);
    const activeKg = activeDecas.reduce((acc, d) => acc + (Number(d.peso_kg) || 0), 0);
    const totalKg = finishedKg + activeKg;
    const issuedInvoices = invoices.filter((i) => i.invoice_status === 'emitida');
    const totalInvoiced = issuedInvoices.reduce((acc, i) => acc + (Number(i.total_amount) || 0), 0);
    const totalPaid = issuedInvoices.reduce((acc, i) => acc + (Number(i.paid_amount) || 0), 0);
    const totalPending = issuedInvoices.reduce((acc, i) => acc + (Number(i.pending_amount) || 0), 0);
    const readyToBillCount = serviceBillings.filter(
      (b) => b.billing_status === 'lista_para_facturar' && !b.active_invoice_id
    ).length;

    return {
      finishedKg,
      totalKg,
      finishedTons: finishedKg / 1000,
      totalTons: totalKg / 1000,
      issuedCount: issuedInvoices.length,
      totalInvoiced,
      totalPaid,
      totalPending,
      readyToBillCount,
    };
  }, [activeDecas, finishedDecas, invoices, serviceBillings]);
  const disEnRuta = recentDIs.filter(
    (d) => d.estado_traslado === 'en_transito' || !d.firmado_transportista
  );
  const hasMissingAuth = Boolean(
    activeCompany && !activeCompany.numero_autorizacion?.trim() && !activeCompany.nima?.trim()
  );

  // Construir lista de actuaciones pendientes con enlace directo y responsable
  const pendingActions: Array<{
    id: string;
    title: string;
    detail: string;
    responsible: string;
    href: string;
    cta: string;
    tone: 'critical' | 'warning' | 'info';
  }> = [];

  for (const di of disEnRuta.slice(0, 3)) {
    const needsCarrierSign = !di.firmado_transportista;
    pendingActions.push({
      id: `di-${di.id}`,
      title: `DI ${di.numero_documento}`,
      detail: needsCarrierSign
        ? `Pendiente de firma del transportista (${di.productor_razon_social} → ${di.gestor_razon_social})`
        : `En traslado hacia ${di.gestor_razon_social} · aceptación ambiental pendiente del gestor`,
      responsible: needsCarrierSign ? 'Transportista' : 'Gestor de destino',
      href: `/residuos/documentos-identificacion/${di.id}`,
      cta: 'Abrir DI',
      tone: needsCarrierSign ? 'warning' : 'info',
    });
  }

  for (const alert of fleetAlerts.slice(0, 3)) {
    pendingActions.push({
      id: `fleet-${alert.entityType}-${alert.entityId ?? alert.entityLabel}-${alert.documentType}`,
      title: `${alert.entityLabel} · ${alert.documentType}`,
      detail: alert.message,
      responsible: 'Transportista',
      href: `/residuos/flota?tab=${alert.entityType === 'vehicle' ? 'vehiculos' : 'conductores'}`,
      cta: 'Revisar flota',
      tone: alert.status === 'caducado' ? 'critical' : 'warning',
    });
  }

  if (hasMissingAuth) {
    pendingActions.push({
      id: 'missing-auth',
      title: 'Habilitación de transporte / NIMA sin registrar',
      detail:
        'Completa tu número de autorización o NIMA en Mi Empresa para que aparezca con referencia verificable en tus PDFs DeCA.',
      responsible: 'Transportista',
      href: '/residuos/mi-empresa',
      cta: 'Completar ficha',
      tone: 'info',
    });
  }

  return (
    <div className="space-y-6">
      {/* Banner operativo principal + CTA 1 toque */}
      <div className="rounded-2xl border border-brand-200 dark:border-brand-900/60 bg-gradient-to-br from-brand-600 to-slate-900 p-5 sm:p-6 text-white shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-semibold">
              Jornada Operativa · Transportista
            </span>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
              Prepara tu recogida o gestiona tus portes de hoy
            </h2>
            <p className="text-xs sm:text-sm text-brand-100 max-w-xl">
              {activeDecas.length} DeCA(s) activos · {disEnRuta.length} DI(s) asignados en curso ·{' '}
              {finishedDecas.length} servicio(s) en histórico.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/residuos/nueva-recogida"
              data-tour="carrier-new-pickup"
              className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-white text-brand-700 hover:bg-brand-50 text-sm font-bold shadow-sm transition"
            >
              <Plus className="w-5 h-5" />
              Nueva recogida
            </Link>
            <Link
              href="/transporte"
              className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-semibold border border-white/20 transition"
            >
              <Truck className="w-4 h-4" />
              Vista Conductor
            </Link>
          </div>
        </div>
      </div>

      {/* Selector de vista: Operativa del día (defecto) vs Estadísticas secundarias */}
      <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1">
          <button
            type="button"
            onClick={() => setViewTab('operativa')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg text-xs font-bold transition cursor-pointer ${
              viewTab === 'operativa'
                ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Clock className="w-4 h-4" />
            Jornada de hoy y pendientes
          </button>
          <button
            type="button"
            onClick={() => setViewTab('estadisticas')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg text-xs font-bold transition cursor-pointer ${
              viewTab === 'estadisticas'
                ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            Estadísticas e indicadores
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => loadOperational(false)}
            disabled={loadingServices}
            title="Actualizar contadores y servicios DeCA"
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingServices ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
          <Link
            href="/residuos/facturacion-transporte"
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
          >
            Facturación y Cobros →
          </Link>
          <Link
            href="/residuos/empresas"
            className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
          >
            Mis Clientes y Destinos →
          </Link>
        </div>
      </div>

      {viewTab === 'estadisticas' ? (
        <div className="space-y-6">
          {/* Actividad real de Transporte (DeCA y Facturación) separada de DI RD 553/2020 */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Actividad de Transporte (Portes DeCA y Facturación)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Datos actualizados en tiempo real desde tus hojas de ruta DeCA y facturación de transporte.
                </p>
              </div>
              <Link
                href="/residuos/deca"
                className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
              >
                Ver todos los DeCA →
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Portes DeCA Finalizados
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
                  {finishedDecas.length}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {activeDecas.length} servicio(s) vigentes / en ruta
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Masa Transportada (DeCA)
                  </span>
                  <Scale className="w-4 h-4 text-brand-600" />
                </div>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
                  {transportMetrics.finishedTons.toLocaleString('es-ES', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  <span className="text-sm font-semibold text-slate-500">t</span>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {transportMetrics.finishedKg.toLocaleString('es-ES')} kg entregados ·{' '}
                  {transportMetrics.totalTons.toLocaleString('es-ES', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  t totales (con en ruta)
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Facturado y Cobrado
                  </span>
                  <Euro className="w-4 h-4 text-emerald-600" />
                </div>
                <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-2">
                  {transportMetrics.totalPaid.toLocaleString('es-ES', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  €
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  De{' '}
                  {transportMetrics.totalInvoiced.toLocaleString('es-ES', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  € en {transportMetrics.issuedCount} factura(s) emitidas
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Pendiente de Cobro
                  </span>
                  <Clock className="w-4 h-4 text-amber-600" />
                </div>
                <p className="text-2xl font-extrabold text-amber-700 dark:text-amber-400 mt-2">
                  {transportMetrics.totalPending.toLocaleString('es-ES', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  €
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {transportMetrics.readyToBillCount} servicio(s) valorados sin facturar
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
              <strong>Nota normativa:</strong> Los bloques inferiores (<em>Balance de Masas</em> y{' '}
              <em>Trazabilidad RD 553/2020</em>) computan exclusivamente <strong>Documentos de Identificación (DI)</strong>{' '}
              emitidos por operadores; los portes <strong>Solo DeCA</strong> se reflejan arriba en tu actividad de transporte.
            </div>
          </div>

          {statisticsSection}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Columna principal: Servicios de hoy y recientes */}
          <div className="lg:col-span-8 space-y-5">
            {/* Favoritos rápidos si existen */}
            {favorites.length > 0 && (
              <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <Star className="w-4 h-4 text-amber-500" />
                    Repetir servicio habitual
                  </span>
                  <Link
                    href="/residuos/nueva-recogida"
                    className="text-xs font-semibold text-amber-800 dark:text-amber-300 hover:underline"
                  >
                    Nuevo favorito →
                  </Link>
                </div>
                <div className="flex flex-wrap gap-2">
                  {favorites.slice(0, 5).map((fav) => (
                    <div
                      key={fav.id}
                      className="inline-flex items-stretch rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 overflow-hidden hover:border-amber-400 transition"
                    >
                      <Link
                        href={`/residuos/nueva-recogida?favoriteId=${fav.id}`}
                        className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-amber-600" />
                        {fav.nombre}
                      </Link>
                      <button
                        type="button"
                        title={`Eliminar favorito «${fav.nombre}»`}
                        aria-label={`Eliminar favorito ${fav.nombre}`}
                        onClick={() => setFavoriteToDelete(fav)}
                        className="min-h-[44px] px-2.5 inline-flex items-center justify-center border-l border-amber-100 dark:border-amber-900/60 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Servicios DeCA activos / hoy */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Servicios de hoy y en curso
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Portes DeCA activos y cerrados recientes con acceso directo a QR, repetición e incidencias.
                  </p>
                </div>
                <Link
                  href="/residuos/deca"
                  className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline shrink-0"
                >
                  Gestionar DeCA →
                </Link>
              </div>

              {loadingServices ? (
                <p className="text-xs text-slate-500 py-6 text-center">Cargando servicios de transporte...</p>
              ) : activeDecas.length === 0 && finishedDecas.length === 0 ? (
                <div className="py-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Todavía no hay servicios registrados hoy.
                  </p>
                  <Link
                    href="/residuos/nueva-recogida"
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold"
                  >
                    <Plus className="w-4 h-4" />
                    Preparar primera recogida
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  {[...activeDecas, ...finishedDecas.slice(0, 3)].map((deca) => {
                    const isFinished = deca.estado === 'finalizado';
                    return (
                      <div
                        key={deca.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                                {deca.numero_deca}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  isFinished
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                    : deca.estado === 'en_transito'
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                      : 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                                }`}
                              >
                                {isFinished
                                  ? 'Porte finalizado'
                                  : deca.estado === 'en_transito'
                                    ? 'En traslado'
                                    : 'Preparado / Vigente'}
                              </span>
                              {deca.numero_di && (
                                <span className="text-[11px] font-mono text-slate-500">
                                  DI {deca.numero_di}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 flex items-center gap-1.5 flex-wrap">
                              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{deca.origen_municipio}</span>
                              <ArrowRight className="w-3 h-3 text-slate-400" />
                              <span>{deca.destino_municipio}</span>
                              <span>·</span>
                              <span className="font-medium">{deca.naturaleza_mercancia}</span>
                              {deca.peso_kg ? <span>({deca.peso_kg} kg)</span> : null}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Siguiente actuación:{' '}
                              <strong className="text-slate-700 dark:text-slate-200">
                                {isFinished
                                  ? 'Conservación documental (la aceptación ambiental del DI corresponde al Gestor de destino)'
                                  : 'Llevar QR en ruta y registrar entrega al finalizar el porte (Responsable: Transportista)'}
                              </strong>
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Link
                            href={`/mobile/deca/${deca.token}`}
                            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                          >
                            <QrCode className="w-4 h-4" />
                            Mostrar QR / DeCA
                          </Link>
                          <Link
                            href={`/residuos/nueva-recogida?repeatDecaId=${deca.id}`}
                            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Repetir
                          </Link>
                          <Link
                            href={`/support?serviceType=deca&serviceId=${deca.id}&serviceRef=${encodeURIComponent(deca.numero_deca)}`}
                            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-semibold text-amber-800 dark:text-amber-300"
                          >
                            <LifeBuoy className="w-3.5 h-3.5" />
                            Ayuda
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* DIs asignados al transportista */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-brand-600" />
                  Documentos de Identificación (DI) asignados
                </h3>
                <Link
                  href="/residuos/documentos-identificacion"
                  className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                >
                  Ver listado DI →
                </Link>
              </div>
              {recentDIs.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  No tienes DIs asignados por operadores del traslado en este momento. Cuando un productor, negociante o gestor te asigne como transportista, aparecerán aquí para consulta y firma.
                </p>
              ) : (
                <div className="space-y-2">
                  {recentDIs.slice(0, 5).map((di) => (
                    <Link
                      key={di.id}
                      href={`/residuos/documentos-identificacion/${di.id}`}
                      className="min-h-[44px] flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                          {di.numero_documento}
                        </span>
                        <p className="text-[11px] text-slate-500 truncate">
                          {di.productor_razon_social} → {di.gestor_razon_social}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 shrink-0">
                        Abrir →
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Columna lateral: Actuaciones pendientes y accesos rápidos */}
          <div className="lg:col-span-4 space-y-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                Actuaciones pendientes ({pendingActions.length})
              </h3>
              {pendingActions.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 p-3 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Sin actuaciones urgentes pendientes.</span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pendingActions.map((item) => (
                    <Link
                      key={item.id}
                      href={item.href}
                      className={`block p-3 rounded-xl border text-xs transition hover:shadow-xs ${
                        item.tone === 'critical'
                          ? 'border-red-200 bg-red-50/70 dark:border-red-900/60 dark:bg-red-950/30 text-red-900 dark:text-red-200'
                          : item.tone === 'warning'
                            ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                            : 'border-sky-200 bg-sky-50/70 dark:border-sky-900/60 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">{item.title}</span>
                        <span className="text-[10px] font-bold uppercase opacity-80">
                          {item.responsible}
                        </span>
                      </div>
                      <p className="mt-1 opacity-90">{item.detail}</p>
                      <span className="mt-2 inline-block font-bold underline">{item.cta} →</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-2 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800">
                Accesos directos del transportista
              </h3>
              {[
                { label: 'Nueva recogida (Asistente 6 pasos)', href: '/residuos/nueva-recogida' },
                { label: 'Mi Flota (Vehículos y Conductores)', href: '/residuos/flota' },
                { label: 'Mis Clientes y Destinos', href: '/residuos/empresas' },
                { label: 'Calendario Operativo', href: '/residuos/calendario' },
                { label: 'Soporte con adjuntos', href: '/support' },
              ].map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 transition"
                >
                  <span>{link.label}</span>
                  <span className="text-brand-600">→</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(favoriteToDelete)}
        onClose={() => setFavoriteToDelete(null)}
        onConfirm={handleConfirmDeleteFavorite}
        variant="danger"
        title="Eliminar servicio habitual"
        message={
          favoriteToDelete
            ? `¿Seguro que quieres eliminar el favorito «${favoriteToDelete.nombre}»? Los servicios DeCA ya emitidos no se verán afectados.`
            : ''
        }
        confirmLabel="Sí, eliminar favorito"
        cancelLabel="Cancelar"
        isLoading={deletingFavorite}
      />
    </div>
  );
}
