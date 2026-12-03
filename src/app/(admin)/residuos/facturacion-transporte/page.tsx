'use client';

// ==============================================================================
// RESIGEST 360 - FACTURACIÓN Y COBROS PARA TRANSPORTISTAS (FASE 2A)
// Circuito: Servicio realizado > Revisión del importe > Borrador > Emisión > Cobro
// Mantiene separados: estado de transporte, documental (DI/DeCA), factura y cobro.
// ==============================================================================

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Receipt,
  Plus,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Download,
  FileCheck2,
  Euro,
  RotateCcw,
  Tag,
  Trash2,
  Search,
  ShieldCheck,
  X,
  FileDown,
  CloudUpload,
  Archive,
  CreditCard,
  Copy,
  ExternalLink,
} from 'lucide-react';
import { useTenant } from '@/context/TenantContext';
import { toast } from '@/context/ToastContext';
import PageHeader from '@/components/common/PageHeader';
import Badge from '@/components/ui/badge/Badge';
import Button from '@/components/ui/button/Button';
import { Modal } from '@/components/ui/modal';
import { ConfirmModal } from '@/components/ui/modal/ConfirmModal';
import Input from '@/components/form/input/InputField';
import Label from '@/components/form/Label';
import { decaService, filterVigenteServices } from '@/services/decaService';
import { companyService } from '@/services/companyService';
import carrierBillingService from '@/services/carrierBillingService';
import carrierPaymentGatewayService from '@/services/carrierPaymentGatewayService';
import { generateIdempotencyKey } from '@/lib/draftStorage';
import {
  buildCarrierInvoiceFilename,
  generateCarrierInvoicePDF,
} from '@/lib/pdf/carrierInvoicePdf';
import {
  ALLOWED_VAT_RATES,
  buildConservationManifest,
  buildInvoiceLinesCsvExport,
  buildInvoicesCsvExport,
  buildPaymentsCsvExport,
  calculateBillingTotals,
  canAccessCarrierBilling,
  DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS,
  MAX_TRANSPORT_PAYMENT_TERMS_DAYS,
} from '@/lib/validations/carrierBilling';
import type { DecaDocument } from '@/types/deca';
import type { Company } from '@/types/wasteManagement';
import type {
  BillingConceptCategory,
  BillingConceptItem,
  CarrierCollectionStatus,
  CarrierInvoice,
  CarrierInvoiceStatus,
  CarrierPaymentLink,
  CarrierServiceBilling,
  CarrierTariff,
  PaymentEntryType,
  PaymentMethodType,
  TariffUnit,
} from '@/types/carrierBilling';

type ActiveTab = 'servicios' | 'facturas' | 'cobros' | 'tarifas';

const CONCEPT_CATEGORY_LABELS: Record<BillingConceptCategory, string> = {
  servicio_base: 'Porte / Servicio base',
  espera: 'Tiempo de espera',
  peaje: 'Peaje / Autopista',
  suplemento_adr: 'Suplemento ADR / Peligroso',
  descuento: 'Descuento comercial',
  otro: 'Otro concepto justificado',
};

const COLLECTION_STATUS_META: Record<
  CarrierCollectionStatus,
  { label: string; color: 'light' | 'info' | 'warning' | 'success' | 'error' }
> = {
  sin_facturar: { label: 'Sin facturar', color: 'light' },
  pendiente: { label: 'Pendiente de cobro', color: 'info' },
  parcial: { label: 'Cobro parcial', color: 'warning' },
  cobrada: { label: 'Cobrada', color: 'success' },
  vencida: { label: 'Vencida', color: 'error' },
  devuelta: { label: 'Devuelta', color: 'error' },
};

const INVOICE_STATUS_META: Record<
  CarrierInvoiceStatus,
  { label: string; color: 'light' | 'info' | 'warning' | 'success' | 'error' }
> = {
  borrador: { label: 'Borrador (revisión humana)', color: 'warning' },
  emitida: { label: 'Emitida', color: 'success' },
  rectificada: { label: 'Rectificada', color: 'info' },
  anulada: { label: 'Anulada', color: 'light' },
};

function formatEuro(val: number): string {
  return `${(Number(val) || 0).toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

export default function CarrierBillingPage() {
  const {
    tenant,
    activeCompany,
    activeCompanyId,
    perfilOperativo,
    isPlatformAdmin,
  } = useTenant();

  const permissions = useMemo(
    () =>
      canAccessCarrierBilling({
        perfilOperativo,
        modules: tenant?.activeModules || [],
        membershipRole: tenant?.membershipRole,
        isAdmin: isPlatformAdmin,
      }),
    [perfilOperativo, tenant?.activeModules, tenant?.membershipRole, isPlatformAdmin]
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('servicios');
  const [loading, setLoading] = useState(true);
  const [schemaWarning, setSchemaWarning] = useState<string | null>(null);

  const [decas, setDecas] = useState<DecaDocument[]>([]);
  const [clients, setClients] = useState<Company[]>([]);
  const [tariffs, setTariffs] = useState<CarrierTariff[]>([]);
  const [serviceBillings, setServiceBillings] = useState<CarrierServiceBilling[]>([]);
  const [invoices, setInvoices] = useState<CarrierInvoice[]>([]);
  const [paymentLinks, setPaymentLinks] = useState<CarrierPaymentLink[]>([]);

  // Filtros compartidos
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');

  // Selección para factura individual o agrupada mensual
  const [selectedBillingIds, setSelectedBillingIds] = useState<number[]>([]);
  const [busyAction, setBusyAction] = useState(false);

  // Modal: Valorar servicio (importes, esperas, peajes, IVA)
  const [valuingDeca, setValuingDeca] = useState<DecaDocument | null>(null);
  const [selectedTariffId, setSelectedTariffId] = useState<string>('');
  const [payerName, setPayerName] = useState('');
  const [payerNif, setPayerNif] = useState('');
  const [payerAddress, setPayerAddress] = useState('');
  const [paymentTermsDays, setPaymentTermsDays] = useState<number>(DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS);
  const [concepts, setConcepts] = useState<BillingConceptItem[]>([]);
  const [valuationNotes, setValuationNotes] = useState('');

  // Modal: Nueva tarifa
  const [tariffModalOpen, setTariffModalOpen] = useState(false);
  const [tariffForm, setTariffForm] = useState({
    payer_company_id: '',
    payer_name: '',
    payer_nif: '',
    payer_address: '',
    name: '',
    unit: 'viaje' as TariffUnit,
    unit_price: 0,
    vat_rate: 21,
    payment_terms_days: DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS,
    valid_from: new Date().toISOString().split('T')[0],
    valid_to: '',
    notes: '',
  });

  // Modal: Registrar cobro / devolución
  const [paymentModalInvoice, setPaymentModalInvoice] = useState<CarrierInvoice | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    entry_type: 'cobro' as PaymentEntryType,
    payment_date: new Date().toISOString().split('T')[0],
    amount: 0,
    method: 'transferencia' as PaymentMethodType,
    reference: '',
    evidence_note: '',
  });

  // Modal: Confirmar revisión humana y emisión de factura
  const [issueModalInvoice, setIssueModalInvoice] = useState<CarrierInvoice | null>(null);
  // Modal: Confirmar descarte/anulación de borrador de factura
  const [cancelDraftModalInvoice, setCancelDraftModalInvoice] = useState<CarrierInvoice | null>(null);
  // Modal: Confirmar envío de borrador a Holded
  const [holdedSyncModalInvoice, setHoldedSyncModalInvoice] = useState<CarrierInvoice | null>(null);
  // Modal: Confirmar eliminación de tarifa
  const [deleteTariffModal, setDeleteTariffModal] = useState<CarrierTariff | null>(null);

  // Modal: Rectificar factura
  const [rectifyModalInvoice, setRectifyModalInvoice] = useState<CarrierInvoice | null>(null);
  const [rectifyReason, setRectifyReason] = useState('');

  // Modal: Pasarela de Pago en Modo Prueba (Fase 2C)
  const [gatewayModalInvoice, setGatewayModalInvoice] = useState<CarrierInvoice | null>(null);
  const [gatewayAmount, setGatewayAmount] = useState<number>(0);
  const [gatewayForceSandbox, setGatewayForceSandbox] = useState<boolean>(false);
  const [linkToCancel, setLinkToCancel] = useState<CarrierPaymentLink | null>(null);

  const loadAll = useCallback(async () => {
    if (!activeCompanyId) return;
    try {
      setLoading(true);
      setSchemaWarning(null);
      const [decaList, companyList] = await Promise.all([
        decaService.getAll().catch(() => [] as DecaDocument[]),
        companyService.getAll().catch(() => [] as Company[]),
      ]);
      setDecas(decaList);
      setClients(
        companyList.filter(
          (c) => !activeCompany?.cif || c.cif?.toUpperCase() !== activeCompany.cif.toUpperCase()
        )
      );

      const [tariffRes, billingRes, invoiceRes, linksRes] = await Promise.allSettled([
        carrierBillingService.getTariffs(activeCompanyId),
        carrierBillingService.getServiceBillings(activeCompanyId),
        carrierBillingService.getInvoices(activeCompanyId),
        carrierPaymentGatewayService.getPaymentLinks(activeCompanyId),
      ]);

      if (tariffRes.status === 'fulfilled') setTariffs(tariffRes.value);
      if (billingRes.status === 'fulfilled') setServiceBillings(billingRes.value);
      if (invoiceRes.status === 'fulfilled') setInvoices(invoiceRes.value);
      if (linksRes.status === 'fulfilled') setPaymentLinks(linksRes.value);

      const rejected = [tariffRes, billingRes, invoiceRes].find((r) => r.status === 'rejected') as
        | PromiseRejectedResult
        | undefined;
      if (rejected) {
        const msg = String(rejected.reason?.message || '');
        if (msg.includes('does not exist') || msg.includes('relation') || msg.includes('schema cache')) {
          setSchemaWarning(
            'Aplica la migración SQL src/SQL/migration-carrier-billing-phase2a.sql en Supabase para activar las tablas de facturación y cobros.'
          );
        }
      }
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, activeCompany?.cif]);

  useEffect(() => {
    if (permissions.canView && activeCompanyId) {
      loadAll();
    } else {
      setLoading(false);
    }
  }, [permissions.canView, activeCompanyId, loadAll]);

  // Autorrefrescar al volver desde la pestaña de la pasarela de pago de prueba (sin requerir F5)
  useEffect(() => {
    if (!permissions.canView || !activeCompanyId) return;
    const handleFocusRefresh = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      loadAll();
    };
    window.addEventListener('focus', handleFocusRefresh);
    document.addEventListener('visibilitychange', handleFocusRefresh);
    return () => {
      window.removeEventListener('focus', handleFocusRefresh);
      document.removeEventListener('visibilitychange', handleFocusRefresh);
    };
  }, [permissions.canView, activeCompanyId, loadAll]);

  const { allLatest: latestDecas } = useMemo(() => filterVigenteServices(decas), [decas]);

  const billingByDecaId = useMemo(() => {
    const map = new Map<number, CarrierServiceBilling>();
    for (const b of serviceBillings) {
      if (b.service_type === 'deca') {
        map.set(b.service_id, b);
      }
    }
    return map;
  }, [serviceBillings]);

  const matchesFilters = useCallback(
    (payer: string, nif: string, dateStr: string, ref = '') => {
      const q = searchQuery.trim().toLowerCase();
      if (q) {
        const hay = `${payer} ${nif} ${ref}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (periodFilter && dateStr && !dateStr.startsWith(periodFilter)) {
        return false;
      }
      return true;
    },
    [searchQuery, periodFilter]
  );

  const filteredDecas = useMemo(
    () =>
      latestDecas.filter((d) => {
        const billing = billingByDecaId.get(d.id);
        return (
          matchesFilters(d.cargador_razon_social, d.cargador_nif, d.fecha_transporte, d.numero_deca) ||
          Boolean(
            billing &&
              matchesFilters(
                billing.payer_name,
                billing.payer_nif,
                billing.service_date,
                d.numero_deca
              )
          )
        );
      }),
    [latestDecas, billingByDecaId, matchesFilters]
  );

  const filteredInvoices = useMemo(
    () =>
      invoices.filter((inv) =>
        matchesFilters(inv.payer_name, inv.payer_nif, inv.issue_date, inv.invoice_number)
      ),
    [invoices, matchesFilters]
  );

  // KPIs
  const readyToInvoiceCount = serviceBillings.filter(
    (b) => b.billing_status === 'lista_para_facturar' && !b.active_invoice_id
  ).length;
  const draftInvoicesCount = invoices.filter((i) => i.invoice_status === 'borrador').length;
  const collectibleInvoices = invoices.filter(
    (i) => i.invoice_status === 'emitida' && i.invoice_type !== 'rectificativa'
  );
  const collectedTotal = collectibleInvoices.reduce(
    (acc, i) => acc + (Number(i.paid_amount) || 0),
    0
  );
  const collectedInvoicesCount = collectibleInvoices.filter(
    (i) => i.collection_status === 'cobrada' || i.collection_status === 'parcial'
  ).length;
  const pendingCollectionTotal = collectibleInvoices.reduce(
    (acc, i) => acc + (Number(i.pending_amount) || 0),
    0
  );
  const overdueInvoicesCount = collectibleInvoices.filter(
    (i) => i.collection_status === 'vencida'
  ).length;

  // Abrir modal de valoración para un DeCA
  const openValuationModal = (deca: DecaDocument) => {
    const existing = billingByDecaId.get(deca.id);
    setValuingDeca(deca);
    setSelectedTariffId(existing?.tariff_id ? String(existing.tariff_id) : '');
    setPayerName(existing?.payer_name || deca.cargador_razon_social || '');
    setPayerNif(existing?.payer_nif || deca.cargador_nif || '');
    setPayerAddress(existing?.payer_address || deca.cargador_domicilio || '');
    setPaymentTermsDays(existing?.payment_terms_days ?? DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS);
    setValuationNotes(existing?.notes || '');
    if (existing && existing.concepts.length > 0) {
      setConcepts(existing.concepts);
    } else {
      const matchingTariff = tariffs.find(
        (t) => t.active && t.payer_nif.toUpperCase() === (deca.cargador_nif || '').toUpperCase()
      );
      const qty =
        matchingTariff?.unit === 'tonelada' && deca.peso_kg
          ? Math.max(0.01, Number((deca.peso_kg / 1000).toFixed(3)))
          : 1;
      setSelectedTariffId(matchingTariff ? String(matchingTariff.id) : '');
      setConcepts([
        {
          category: 'servicio_base',
          description: `Transporte ${deca.origen_municipio} → ${deca.destino_municipio} (${deca.naturaleza_mercancia})`,
          unit: matchingTariff?.unit || 'viaje',
          quantity: qty,
          unit_price: matchingTariff ? Number(matchingTariff.unit_price) : 0,
          discount_pct: 0,
          vat_rate: matchingTariff ? Number(matchingTariff.vat_rate) : 21,
        },
      ]);
      if (matchingTariff) {
        setPaymentTermsDays(matchingTariff.payment_terms_days);
      }
    }
  };

  const applyTariffToValuation = (tariffIdStr: string) => {
    setSelectedTariffId(tariffIdStr);
    const t = tariffs.find((item) => String(item.id) === tariffIdStr);
    if (!t || !valuingDeca) return;
    const qty =
      t.unit === 'tonelada' && valuingDeca.peso_kg
        ? Math.max(0.01, Number((valuingDeca.peso_kg / 1000).toFixed(3)))
        : 1;
    setPaymentTermsDays(t.payment_terms_days);
    setConcepts((prev) => {
      const rest = prev.slice(1);
      return [
        {
          category: 'servicio_base',
          description: `${t.name} (${valuingDeca.origen_municipio} → ${valuingDeca.destino_municipio})`,
          unit: t.unit,
          quantity: qty,
          unit_price: Number(t.unit_price),
          discount_pct: 0,
          vat_rate: Number(t.vat_rate),
        },
        ...rest,
      ];
    });
  };

  const handleSaveValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valuingDeca || !activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      await carrierBillingService.saveServiceBilling({
        company_id: activeCompanyId,
        service_type: 'deca',
        service_id: valuingDeca.id,
        service_reference: valuingDeca.numero_deca,
        service_date: valuingDeca.fecha_transporte,
        transport_status: valuingDeca.estado === 'finalizado' ? 'finalizado' : 'en_curso',
        document_status: valuingDeca.estado === 'finalizado' ? 'deca_finalizado' : 'deca_vigente',
        payer_name: payerName,
        payer_nif: payerNif,
        payer_address: payerAddress,
        tariff_id: selectedTariffId ? Number(selectedTariffId) : null,
        concepts,
        payment_terms_days: paymentTermsDays,
        notes: valuationNotes,
      });
      toast.success(`Importe del servicio ${valuingDeca.numero_deca} guardado y listo para facturar.`);
      setValuingDeca(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo guardar la valoración del servicio.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateInvoice = async (
    invoiceType: 'individual' | 'recapitulativa_mensual',
    explicitIds?: number[]
  ) => {
    const targetIds = explicitIds && explicitIds.length > 0 ? explicitIds : selectedBillingIds;
    if (!activeCompany || !activeCompanyId || targetIds.length === 0 || busyAction) return;
    try {
      setBusyAction(true);
      const created = await carrierBillingService.createInvoiceDraft({
        company_id: activeCompanyId,
        service_billing_ids: targetIds,
        invoice_type: invoiceType,
        issuer_name: activeCompany.razon_social || activeCompany.nombre_comercial || 'Transportista',
        issuer_nif: activeCompany.cif || '',
        issuer_address: activeCompany.domicilio_social || activeCompany.domicilio_instalacion || '',
        idempotency_key: generateIdempotencyKey('inv'),
        is_test_mode: true,
      });
      toast.success(`Borrador ${created.invoice_number} creado. Revísalo antes de emitir.`);
      setSelectedBillingIds([]);
      setActiveTab('facturas');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo generar el borrador de factura.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleIssueInvoice = (invoice: CarrierInvoice) => {
    if (!activeCompanyId || busyAction) return;
    setIssueModalInvoice(invoice);
  };

  const handleConfirmIssueInvoice = async () => {
    if (!issueModalInvoice || !activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      await carrierBillingService.issueInvoice(issueModalInvoice.id, activeCompanyId);
      toast.success(
        `Factura ${issueModalInvoice.invoice_number} emitida y pasada a seguimiento de cobros.`
      );
      setIssueModalInvoice(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo emitir la factura.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmCancelDraft = async () => {
    if (!cancelDraftModalInvoice || !activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      await carrierBillingService.cancelInvoiceDraft(cancelDraftModalInvoice.id, activeCompanyId);
      toast.success(
        `Borrador ${cancelDraftModalInvoice.invoice_number} descartado. Los servicios vuelven a estar listos para editar o facturar.`
      );
      setCancelDraftModalInvoice(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo descartar el borrador de factura.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRectifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rectifyModalInvoice || !activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      const rect = await carrierBillingService.rectifyInvoice(
        {
          original_invoice_id: rectifyModalInvoice.id,
          reason: rectifyReason,
          idempotency_key: generateIdempotencyKey('rect'),
        },
        activeCompanyId
      );
      toast.success(
        `Rectificativa ${rect.invoice_number} emitida conservando relación con ${rectifyModalInvoice.invoice_number}.`
      );
      setRectifyModalInvoice(null);
      setRectifyReason('');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo emitir la rectificativa.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalInvoice || !activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      const { invoice } = await carrierBillingService.recordPayment(
        {
          invoice_id: paymentModalInvoice.id,
          entry_type: paymentForm.entry_type,
          payment_date: paymentForm.payment_date,
          amount: Number(paymentForm.amount),
          method: paymentForm.method,
          reference: paymentForm.reference,
          evidence_note: paymentForm.evidence_note,
          is_test_mode: true,
        },
        activeCompanyId
      );
      toast.success(
        `Movimiento registrado. Saldo pendiente de ${invoice.invoice_number}: ${formatEuro(invoice.pending_amount)}.`
      );
      setPaymentModalInvoice(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo registrar el movimiento de cobro.');
    } finally {
      setBusyAction(false);
    }
  };

  const openGatewayModal = (inv: CarrierInvoice) => {
    setGatewayModalInvoice(inv);
    setGatewayAmount(Number(inv.pending_amount) || 0);
    setGatewayForceSandbox(false);
  };

  const handleCreatePaymentLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gatewayModalInvoice || !activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      const link = await carrierPaymentGatewayService.createPaymentLink({
        invoice_id: gatewayModalInvoice.id,
        amount: Number(gatewayAmount),
        force_sandbox: gatewayForceSandbox,
        idempotency_key: generateIdempotencyKey('paylink'),
      });
      toast.success(
        `Enlace de cobro en Modo Prueba generado (${link.provider === 'stripe_test' ? 'Stripe Test' : 'Sandbox Integrado'}).`
      );
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo generar el enlace de pago de prueba.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmCancelPaymentLink = async () => {
    if (!linkToCancel || !activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      await carrierPaymentGatewayService.cancelPaymentLink(linkToCancel.id, activeCompanyId);
      toast.success('Enlace de pago cancelado.');
      setLinkToCancel(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo cancelar el enlace de pago.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyPaymentUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Enlace de pago de prueba copiado al portapapeles.');
    } catch {
      toast.info('Abre la pasarela directamente con el botón «Abrir pasarela».');
    }
  };

  const handleSaveTariff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      await carrierBillingService.createTariff({
        company_id: activeCompanyId,
        payer_company_id: tariffForm.payer_company_id ? Number(tariffForm.payer_company_id) : null,
        payer_name: tariffForm.payer_name,
        payer_nif: tariffForm.payer_nif,
        payer_address: tariffForm.payer_address || null,
        name: tariffForm.name,
        unit: tariffForm.unit,
        unit_price: Number(tariffForm.unit_price),
        vat_rate: Number(tariffForm.vat_rate),
        payment_terms_days: Number(tariffForm.payment_terms_days),
        valid_from: tariffForm.valid_from,
        valid_to: tariffForm.valid_to || null,
        notes: tariffForm.notes || null,
      });
      toast.success(`Tarifa «${tariffForm.name}» guardada.`);
      setTariffModalOpen(false);
      setTariffForm({
        payer_company_id: '',
        payer_name: '',
        payer_nif: '',
        payer_address: '',
        name: '',
        unit: 'viaje',
        unit_price: 0,
        vat_rate: 21,
        payment_terms_days: DEFAULT_TRANSPORT_PAYMENT_TERMS_DAYS,
        valid_from: new Date().toISOString().split('T')[0],
        valid_to: '',
        notes: '',
      });
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo guardar la tarifa.');
    } finally {
      setBusyAction(false);
    }
  };

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const today = new Date().toISOString().split('T')[0];
    const csv = buildInvoicesCsvExport(filteredInvoices);
    triggerDownload(`\uFEFF${csv}`, `facturas_transporte_${today}.csv`, 'text/csv;charset=utf-8;');
    toast.success('CSV de facturas exportado para conservación mercantil (Art. 30 CCom).');
  };

  const handleExportConservationPack = () => {
    const today = new Date().toISOString().split('T')[0];
    triggerDownload(
      `\uFEFF${buildInvoicesCsvExport(filteredInvoices)}`,
      `conservacion_6a_facturas_${today}.csv`,
      'text/csv;charset=utf-8;'
    );
    triggerDownload(
      `\uFEFF${buildInvoiceLinesCsvExport(filteredInvoices)}`,
      `conservacion_6a_lineas_${today}.csv`,
      'text/csv;charset=utf-8;'
    );
    triggerDownload(
      `\uFEFF${buildPaymentsCsvExport(filteredInvoices)}`,
      `conservacion_6a_cobros_${today}.csv`,
      'text/csv;charset=utf-8;'
    );
    const manifest = buildConservationManifest({
      companyName: activeCompany?.razon_social || activeCompany?.nombre_comercial || 'Empresa',
      companyNif: activeCompany?.cif || '',
      invoices: filteredInvoices,
    });
    triggerDownload(
      JSON.stringify(manifest, null, 2),
      `conservacion_6a_manifiesto_${today}.json`,
      'application/json;charset=utf-8;'
    );
    toast.success('Paquete de conservación 6 años descargado (Facturas, Líneas, Cobros y Manifiesto).');
  };

  const handleDownloadInvoicePdf = (inv: CarrierInvoice) => {
    try {
      const pdfDoc = generateCarrierInvoicePDF(inv);
      pdfDoc.save(buildCarrierInvoiceFilename(inv));
      toast.success(`PDF generado para ${inv.invoice_number}.`);
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo generar el PDF de la factura.');
    }
  };

  const handleSyncHolded = (inv: CarrierInvoice) => {
    if (!activeCompanyId || busyAction) return;
    if (!activeCompany?.holded_api_key) {
      toast.warning(
        'Configura tu API Key de Holded en Mi Empresa antes de sincronizar borradores fiscales.'
      );
      return;
    }
    setHoldedSyncModalInvoice(inv);
  };

  const handleConfirmSyncHolded = async () => {
    if (!holdedSyncModalInvoice || !activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      const updated = await carrierBillingService.syncInvoiceWithHolded(
        holdedSyncModalInvoice.id,
        {
          companyId: activeCompanyId,
          allowTestModeSync: Boolean(holdedSyncModalInvoice.is_test_mode),
        }
      );
      toast.success(
        `Borrador sincronizado en Holded (ID ${updated.external_invoice_id}) pendiente de aprobación fiscal humana.`
      );
      setHoldedSyncModalInvoice(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Error al sincronizar con Holded (marcado en estado de error).');
      setHoldedSyncModalInvoice(null);
      await loadAll();
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmDeleteTariff = async () => {
    if (!deleteTariffModal || !activeCompanyId || busyAction) return;
    try {
      setBusyAction(true);
      await carrierBillingService.deleteTariff(deleteTariffModal.id, activeCompanyId);
      toast.success(`Tarifa «${deleteTariffModal.name}» eliminada.`);
      setDeleteTariffModal(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo eliminar la tarifa.');
    } finally {
      setBusyAction(false);
    }
  };

  const valuationPreview = useMemo(() => calculateBillingTotals(concepts), [concepts]);

  if (!permissions.canView) {
    return (
      <div className="max-w-xl mx-auto py-12 text-center space-y-3">
        <ShieldCheck className="w-10 h-10 text-amber-600 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900 dark:text-white">
          Acceso restringido a administración
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {permissions.denialReason || 'No dispones de permisos para consultar facturación y cobros.'}
        </p>
        <Link href="/app" className="inline-block text-sm font-semibold text-brand-600 hover:underline">
          Volver al inicio →
        </Link>
      </div>
    );
  }

  return (
    <div data-tour="carrier-billing-header" className="space-y-6 pb-16">
      <PageHeader
        title="Facturación y Cobros de Transporte"
        breadcrumbTitle="Facturación Transporte"
        badge={
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="light" color="info">
              Fase 2A + 2B · PDF y Holded SIF
            </Badge>
            <Badge variant="light" color="warning">
              Modo prueba: revisión humana obligatoria
            </Badge>
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={filteredInvoices.length === 0}
              startIcon={<Download className="w-4 h-4" />}
            >
              CSV Facturas
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportConservationPack}
              disabled={filteredInvoices.length === 0}
              startIcon={<Archive className="w-4 h-4" />}
            >
              Paquete 6 años
            </Button>
            {permissions.canWrite && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setTariffModalOpen(true)}
                startIcon={<Plus className="w-4 h-4" />}
              >
                Nueva tarifa
              </Button>
            )}
          </div>
        }
      />

      {schemaWarning && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <strong>Migración pendiente en BD:</strong> {schemaWarning}
          </div>
        </div>
      )}

      {/* Aviso normativo de separación de estados */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong>Separación estricta de estados:</strong> el cierre del transporte (DeCA) o un DI firmado no acreditan facturación ni cobro. El acceso de conductores está separado de tarifas y facturas.
        </span>
        <span className="font-mono text-[11px] text-slate-400">
          Ley 15/2009 art. 41 · RD 1619/2012 · Art. 30 CCom
        </span>
      </div>

      {/* KPIs principales */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <span className="text-[11px] font-semibold uppercase text-slate-500">Listos para facturar</span>
          <p className="text-2xl font-extrabold text-brand-600 dark:text-brand-400 mt-1">
            {readyToInvoiceCount}
          </p>
          <span className="text-[11px] text-slate-500">Servicios valorados sin factura</span>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <span className="text-[11px] font-semibold uppercase text-slate-500">Borradores</span>
          <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">
            {draftInvoicesCount}
          </p>
          <span className="text-[11px] text-slate-500">Pendientes de revisión humana</span>
        </div>
        <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 p-4">
          <span className="text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
            Total cobrado
          </span>
          <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
            {formatEuro(collectedTotal)}
          </p>
          <span className="text-[11px] text-slate-500">
            {collectedInvoicesCount} factura(s) cobradas o parciales
          </span>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <span className="text-[11px] font-semibold uppercase text-slate-500">Pendiente de cobro</span>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
            {formatEuro(pendingCollectionTotal)}
          </p>
          <span className="text-[11px] text-slate-500">Sobre facturas emitidas</span>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <span className="text-[11px] font-semibold uppercase text-slate-500">Facturas vencidas</span>
          <p className="text-2xl font-extrabold text-red-600 dark:text-red-400 mt-1">
            {overdueInvoicesCount}
          </p>
          <span className="text-[11px] text-slate-500">Superado el vencimiento</span>
        </div>
      </div>

      {/* Pestañas + búsqueda por cliente y periodo */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1 gap-1">
          {(
            [
              { id: 'servicios', label: '1. Servicios y Valoración', icon: FileCheck2 },
              { id: 'facturas', label: '2. Facturas', icon: Receipt },
              { id: 'cobros', label: '3. Cobros y Vencimientos', icon: Euro },
              { id: 'tarifas', label: '4. Clientes y Tarifas', icon: Tag },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar cliente, NIF o nº..."
              className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
          </div>
          <input
            type="month"
            aria-label="Filtrar por mes"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          />
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          Cargando circuito de facturación y cobros...
        </div>
      ) : activeTab === 'servicios' ? (
        <div className="space-y-4">
          {/* Barra de selección para facturación individual o agrupada mensual */}
          {selectedBillingIds.length > 0 && permissions.canWrite && (
            <div className="sticky top-16 z-10 rounded-2xl border border-brand-300 dark:border-brand-700 bg-brand-50 dark:bg-brand-950/50 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
              <span className="text-xs font-bold text-brand-900 dark:text-brand-200">
                {selectedBillingIds.length} servicio(s) seleccionado(s) para preparar borrador
              </span>
              <div className="flex flex-wrap gap-2">
                {selectedBillingIds.length === 1 && (
                  <Button
                    size="sm"
                    disabled={busyAction}
                    onClick={() => handleCreateInvoice('individual')}
                  >
                    Crear borrador individual
                  </Button>
                )}
                <Button
                  size="sm"
                  variant={selectedBillingIds.length > 1 ? 'primary' : 'outline'}
                  disabled={busyAction}
                  onClick={() => handleCreateInvoice('recapitulativa_mensual')}
                >
                  Crear factura agrupada mensual
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedBillingIds([])}
                >
                  Limpiar
                </Button>
              </div>
            </div>
          )}

          {selectedBillingIds.length === 0 && readyToInvoiceCount > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
              Pulsa <strong>Crear borrador</strong> para facturar un servicio individual, o marca la casilla{' '}
              <strong>Agrupar</strong> en varios servicios del mismo cliente y mes para emitir una factura recapitulativa mensual.
            </div>
          )}

          {filteredDecas.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              No hay servicios DeCA que coincidan con el filtro.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredDecas.map((deca) => {
                const billing = billingByDecaId.get(deca.id);
                const canSelect = Boolean(
                  billing &&
                    billing.billing_status === 'lista_para_facturar' &&
                    !billing.active_invoice_id
                );
                const isSelected = Boolean(billing && selectedBillingIds.includes(billing.id));
                const linkedInvoice = billing?.active_invoice_id
                  ? invoices.find((i) => i.id === billing.active_invoice_id)
                  : undefined;

                return (
                  <div
                    key={deca.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        {canSelect && billing && (
                          <label
                            title="Seleccionar este servicio para incluirlo en una factura agrupada mensual o individual"
                            className={`min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-1 px-2 py-1.5 rounded-xl border transition cursor-pointer select-none ${
                              isSelected
                                ? 'border-brand-400 bg-brand-50 text-brand-700 dark:border-brand-600 dark:bg-brand-950/40 dark:text-brand-300'
                                : 'border-slate-200 bg-slate-50/70 text-slate-500 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              aria-label={`Seleccionar ${deca.numero_deca} para facturación agrupada`}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedBillingIds((prev) => [...prev, billing.id]);
                                } else {
                                  setSelectedBillingIds((prev) => prev.filter((id) => id !== billing.id));
                                }
                              }}
                              className="w-4 h-4 rounded border-slate-300 accent-brand-600 cursor-pointer"
                            />
                            <span className="text-[10px] font-semibold leading-none">
                              Agrupar
                            </span>
                          </label>
                        )}
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                              {deca.numero_deca}
                            </span>
                            <span className="text-xs text-slate-500">{deca.fecha_transporte}</span>
                            <Badge variant="light" color={deca.estado === 'finalizado' ? 'success' : 'info'}>
                              Transporte: {deca.estado === 'finalizado' ? 'Finalizado' : 'En curso'}
                            </Badge>
                            <Badge variant="light" color={deca.numero_di ? 'success' : 'light'}>
                              Doc: {deca.numero_di ? `DI ${deca.numero_di}` : 'Solo DeCA'}
                            </Badge>
                            <Badge
                              variant="light"
                              color={
                                billing?.billing_status === 'facturada'
                                  ? 'success'
                                  : billing?.billing_status === 'en_borrador'
                                    ? 'warning'
                                    : billing
                                      ? 'info'
                                      : 'light'
                              }
                            >
                              Factura:{' '}
                              {linkedInvoice
                                ? `${linkedInvoice.invoice_number} (${linkedInvoice.invoice_status})`
                                : billing
                                  ? 'Lista para facturar'
                                  : 'Pendiente de valorar'}
                            </Badge>
                            {linkedInvoice && (
                              <Badge
                                variant="light"
                                color={COLLECTION_STATUS_META[linkedInvoice.collection_status].color}
                              >
                                Cobro: {COLLECTION_STATUS_META[linkedInvoice.collection_status].label}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-200 font-medium">
                            Cliente: {billing?.payer_name || deca.cargador_razon_social} ({billing?.payer_nif || deca.cargador_nif})
                          </p>
                          <p className="text-xs text-slate-500">
                            {deca.origen_municipio} → {deca.destino_municipio} · {deca.naturaleza_mercancia}
                            {deca.peso_kg ? ` (${deca.peso_kg} kg)` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col sm:items-end gap-2">
                        {billing ? (
                          <div className="text-right">
                            <p className="text-base font-extrabold text-slate-900 dark:text-white">
                              {formatEuro(billing.total_amount)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Base {formatEuro(billing.taxable_base)} + IVA {formatEuro(billing.vat_amount)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-slate-400">Sin importe asignado</span>
                        )}

                        {permissions.canWrite && !billing?.active_invoice_id && (
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => openValuationModal(deca)}
                              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-brand-300 dark:border-brand-700 bg-brand-50/70 dark:bg-brand-950/30 text-xs font-bold text-brand-700 dark:text-brand-300 hover:bg-brand-100 cursor-pointer"
                            >
                              {billing ? 'Editar importe / suplementos' : 'Valorar importe'}
                            </button>
                            {canSelect && billing && permissions.canIssue && (
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleCreateInvoice('individual', [billing.id])}
                                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                              >
                                <Receipt className="w-4 h-4" />
                                Crear borrador
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activeTab === 'facturas' ? (
        <div className="space-y-3">
          {filteredInvoices.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              No hay facturas registradas todavía. Valora uno o varios servicios en la pestaña 1 para crear tu primer borrador.
            </div>
          ) : (
            filteredInvoices.map((inv) => {
              const invMeta = INVOICE_STATUS_META[inv.invoice_status];
              const colMeta = COLLECTION_STATUS_META[inv.collection_status];
              return (
                <div
                  key={inv.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                          {inv.invoice_number}
                        </span>
                        <Badge variant="light" color={invMeta.color}>
                          {invMeta.label}
                        </Badge>
                        <Badge variant="light" color={colMeta.color}>
                          Cobro: {colMeta.label}
                        </Badge>
                        {inv.invoice_type === 'recapitulativa_mensual' && (
                          <Badge variant="light" color="info">
                            Agrupada {inv.period_month}
                          </Badge>
                        )}
                        {inv.rectifies_invoice_number && (
                          <Badge variant="light" color="warning">
                            Rectifica a {inv.rectifies_invoice_number}
                          </Badge>
                        )}
                        {inv.external_sync_status !== 'no_enviada' && (
                          <Badge
                            variant="light"
                            color={
                              inv.external_sync_status === 'enviada'
                                ? 'success'
                                : inv.external_sync_status === 'pendiente'
                                  ? 'info'
                                  : 'error'
                            }
                          >
                            Holded: {inv.external_sync_status}
                            {inv.external_invoice_id ? ` (${inv.external_invoice_id})` : ''}
                          </Badge>
                        )}
                      </div>
                      {inv.external_sync_error && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">
                          Error sincronización externa: {inv.external_sync_error}
                        </p>
                      )}
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {inv.payer_name} ({inv.payer_nif})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Emisión: {inv.issue_date} · Vencimiento: {inv.due_date}
                        {inv.human_reviewed_by ? ` · Revisada por ${inv.human_reviewed_by}` : ''}
                      </p>
                      {inv.rectification_reason && (
                        <p className="text-xs text-amber-800 dark:text-amber-300">
                          <strong>Motivo rectificación:</strong> {inv.rectification_reason}
                        </p>
                      )}
                    </div>

                    <div className="text-right space-y-1">
                      <p className="text-lg font-extrabold text-slate-900 dark:text-white">
                        {formatEuro(inv.total_amount)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Base {formatEuro(inv.taxable_base)} + IVA {formatEuro(inv.vat_amount)}
                      </p>
                      {inv.invoice_status === 'emitida' && (
                        <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Cobrado: {formatEuro(inv.paid_amount)} · Pendiente: {formatEuro(inv.pending_amount)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Líneas enlazadas con sus servicios */}
                  {inv.lines && inv.lines.length > 0 && (
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 space-y-1 text-xs">
                      {inv.lines.map((line, i) => (
                        <div key={line.id ?? i} className="flex justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-200 truncate">
                            {line.description} ({line.quantity} × {formatEuro(line.unit_price)} · IVA {line.vat_rate}%)
                          </span>
                          <span className="font-mono font-semibold shrink-0">
                            {formatEuro(line.line_total)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Acciones */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleDownloadInvoicePdf(inv)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                    >
                      <FileDown className="w-4 h-4" />
                      Descargar PDF
                    </button>
                    {permissions.canIssue && inv.invoice_status === 'borrador' && (
                      <>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleIssueInvoice(inv)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Revisar y Emitir
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => setCancelDraftModalInvoice(inv)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 text-xs font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                          Descartar borrador
                        </button>
                      </>
                    )}
                    {permissions.canIssue &&
                      inv.invoice_status === 'emitida' &&
                      inv.external_sync_status !== 'enviada' && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleSyncHolded(inv)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 text-xs font-semibold cursor-pointer"
                        >
                          <CloudUpload className="w-4 h-4" />
                          Enviar borrador a Holded
                        </button>
                      )}
                    {permissions.canManagePayments &&
                      inv.invoice_status === 'emitida' &&
                      inv.invoice_type !== 'rectificativa' && (
                        <>
                          {Number(inv.pending_amount) > 0 && (
                            <button
                              type="button"
                              onClick={() => openGatewayModal(inv)}
                              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-violet-300 dark:border-violet-700 bg-violet-50/80 dark:bg-violet-950/30 text-violet-800 dark:text-violet-200 hover:bg-violet-100 text-xs font-bold cursor-pointer"
                            >
                              <CreditCard className="w-4 h-4" />
                              Pasarela de pago (Prueba)
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentModalInvoice(inv);
                              setPaymentForm({
                                entry_type: 'cobro',
                                payment_date: new Date().toISOString().split('T')[0],
                                amount: Number(inv.pending_amount) || 0,
                                method: 'transferencia',
                                reference: '',
                                evidence_note: '',
                              });
                            }}
                            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold cursor-pointer"
                          >
                            <Euro className="w-4 h-4" />
                            Registrar cobro / devolución
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRectifyModalInvoice(inv);
                              setRectifyReason('');
                            }}
                            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer"
                          >
                            <RotateCcw className="w-4 h-4" />
                            Rectificar
                          </button>
                        </>
                      )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : activeTab === 'cobros' ? (
        <div className="space-y-3">
          {filteredInvoices.filter(
            (i) => i.invoice_status === 'emitida' && i.invoice_type !== 'rectificativa'
          ).length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              No hay facturas emitidas en seguimiento de cobro.
            </div>
          ) : (
            filteredInvoices
              .filter((i) => i.invoice_status === 'emitida' && i.invoice_type !== 'rectificativa')
              .map((inv) => {
                const colMeta = COLLECTION_STATUS_META[inv.collection_status];
                return (
                  <div
                    key={inv.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm font-bold">{inv.invoice_number}</span>
                          <Badge variant="light" color={colMeta.color}>
                            {colMeta.label}
                          </Badge>
                          <span className="text-xs text-slate-500 flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            Vence {inv.due_date}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                          {inv.payer_name} ({inv.payer_nif})
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          Pendiente: {formatEuro(inv.pending_amount)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Cobrado {formatEuro(inv.paid_amount)} de {formatEuro(inv.total_amount)}
                        </p>
                      </div>
                    </div>

                    {inv.payments && inv.payments.length > 0 && (
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-1.5 text-xs">
                        {inv.payments.map((p) => (
                          <div key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              <strong className="uppercase">{p.entry_type}</strong> · {p.payment_date} · {p.method}
                              {p.reference ? ` · Ref: ${p.reference}` : ''}
                              {p.evidence_note ? ` (${p.evidence_note})` : ''}
                            </span>
                            <span
                              className={`font-mono font-bold ${
                                p.entry_type === 'devolucion' ? 'text-red-600' : 'text-emerald-600'
                              }`}
                            >
                              {p.entry_type === 'devolucion' ? '-' : '+'}
                              {formatEuro(p.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {permissions.canManagePayments && (
                      <div className="flex flex-wrap items-center gap-2">
                        {Number(inv.pending_amount) > 0 && (
                          <button
                            type="button"
                            onClick={() => openGatewayModal(inv)}
                            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-violet-300 dark:border-violet-700 bg-violet-50/80 dark:bg-violet-950/30 text-violet-800 dark:text-violet-200 hover:bg-violet-100 text-xs font-bold cursor-pointer"
                          >
                            <CreditCard className="w-4 h-4" />
                            Pasarela de pago (Prueba)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentModalInvoice(inv);
                            setPaymentForm({
                              entry_type: 'cobro',
                              payment_date: new Date().toISOString().split('T')[0],
                              amount: Number(inv.pending_amount) || 0,
                              method: 'transferencia',
                              reference: '',
                              evidence_note: '',
                            });
                          }}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          Registrar movimiento manual
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
          )}
        </div>
      ) : (
        /* Pestaña 4: Clientes y Tarifas */
        <div className="space-y-3">
          {tariffs.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
              <p className="text-sm text-slate-500">
                Todavía no tienes tarifas configuradas por cliente pagador.
              </p>
              {permissions.canWrite && (
                <Button size="sm" onClick={() => setTariffModalOpen(true)}>
                  Crear primera tarifa
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {tariffs.map((t) => (
                <div
                  key={t.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">{t.name}</span>
                      <Badge variant="light" color="info">
                        {formatEuro(t.unit_price)} / {t.unit}
                      </Badge>
                    </div>
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                      {t.payer_name} ({t.payer_nif})
                    </p>
                    <p className="text-[11px] text-slate-500">
                      IVA {t.vat_rate}% · Vencimiento {t.payment_terms_days} días · Vigente desde {t.valid_from}
                      {t.valid_to ? ` hasta ${t.valid_to}` : ''}
                    </p>
                  </div>
                  {permissions.canWrite && (
                    <button
                      type="button"
                      aria-label={`Eliminar tarifa ${t.name}`}
                      title={`Eliminar tarifa ${t.name}`}
                      onClick={() => setDeleteTariffModal(t)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: VALORAR IMPORTE DEL SERVICIO */}
      <Modal
        isOpen={Boolean(valuingDeca)}
        onClose={() => setValuingDeca(null)}
        className="max-w-3xl max-h-[90vh] overflow-y-auto p-6"
      >
        {valuingDeca && (
          <form onSubmit={handleSaveValuation} className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Importe del servicio {valuingDeca.numero_deca}
                </h3>
                <p className="text-xs text-slate-500">
                  Añade tarifa base, esperas, peajes, descuentos y tipo de IVA por concepto.
                </p>
              </div>
              <button type="button" onClick={() => setValuingDeca(null)} aria-label="Cerrar">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            {tariffs.length > 0 && (
              <div>
                <Label htmlFor="val_tariff">Aplicar tarifa de cliente (opcional)</Label>
                <select
                  id="val_tariff"
                  value={selectedTariffId}
                  onChange={(e) => applyTariffToValuation(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                >
                  <option value="">-- Introducción manual --</option>
                  {tariffs.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.payer_name} ({formatEuro(t.unit_price)}/{t.unit} · IVA {t.vat_rate}%)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="val_payer_name" required>Cliente pagador</Label>
                <Input
                  id="val_payer_name"
                  type="text"
                  value={payerName}
                  onChange={(e) => setPayerName(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="val_payer_nif" required>NIF / CIF pagador</Label>
                <Input
                  id="val_payer_nif"
                  type="text"
                  className="font-mono"
                  value={payerNif}
                  onChange={(e) => setPayerNif(e.target.value.toUpperCase())}
                />
              </div>
              <div>
                <Label htmlFor="val_terms">Vencimiento (días, máx. {MAX_TRANSPORT_PAYMENT_TERMS_DAYS})</Label>
                <Input
                  id="val_terms"
                  type="number"
                  min="0"
                  max={String(MAX_TRANSPORT_PAYMENT_TERMS_DAYS)}
                  value={paymentTermsDays}
                  onChange={(e) => setPaymentTermsDays(Number(e.target.value))}
                />
              </div>
            </div>

            {/* Conceptos editables */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-500">
                  Conceptos facturables (base, esperas, peajes, suplementos)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setConcepts((prev) => [
                      ...prev,
                      {
                        category: 'espera',
                        description: 'Tiempo de espera en carga/descarga',
                        unit: 'hora',
                        quantity: 1,
                        unit_price: 0,
                        discount_pct: 0,
                        vat_rate: 21,
                      },
                    ])
                  }
                  className="text-xs font-bold text-brand-600 hover:underline cursor-pointer"
                >
                  + Añadir espera / peaje / concepto
                </button>
              </div>

              {concepts.map((c, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-4 space-y-1">
                      <label
                        htmlFor={`concept-cat-${idx}`}
                        className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                      >
                        Tipo de concepto
                      </label>
                      <select
                        id={`concept-cat-${idx}`}
                        value={c.category}
                        onChange={(e) => {
                          const val = e.target.value as BillingConceptCategory;
                          setConcepts((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, category: val } : item))
                          );
                        }}
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                      >
                        {Object.entries(CONCEPT_CATEGORY_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-8 space-y-1">
                      <label
                        htmlFor={`concept-desc-${idx}`}
                        className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                      >
                        Descripción del concepto
                      </label>
                      <input
                        id={`concept-desc-${idx}`}
                        type="text"
                        placeholder="Ej. Porte origen -> destino, espera 1h, peaje..."
                        value={c.description}
                        onChange={(e) =>
                          setConcepts((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, description: e.target.value } : item
                            )
                          )
                        }
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
                    <div className="space-y-1">
                      <label
                        htmlFor={`concept-qty-${idx}`}
                        className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                      >
                        Cantidad
                      </label>
                      <input
                        id={`concept-qty-${idx}`}
                        type="number"
                        step="any"
                        placeholder="1"
                        aria-label="Cantidad"
                        value={c.quantity}
                        onChange={(e) =>
                          setConcepts((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, quantity: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor={`concept-price-${idx}`}
                        className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                      >
                        Precio unit. (€)
                      </label>
                      <input
                        id={`concept-price-${idx}`}
                        type="number"
                        step="0.01"
                        placeholder="0,00"
                        aria-label="Precio unitario"
                        value={c.unit_price}
                        onChange={(e) =>
                          setConcepts((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, unit_price: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor={`concept-dto-${idx}`}
                        className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                      >
                        Descuento (%)
                      </label>
                      <input
                        id={`concept-dto-${idx}`}
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        placeholder="0"
                        aria-label="Descuento porcentaje"
                        value={c.discount_pct ?? 0}
                        onChange={(e) =>
                          setConcepts((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, discount_pct: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor={`concept-vat-${idx}`}
                        className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                      >
                        IVA (%)
                      </label>
                      <select
                        id={`concept-vat-${idx}`}
                        aria-label="IVA porcentaje"
                        value={c.vat_rate}
                        onChange={(e) =>
                          setConcepts((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, vat_rate: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                      >
                        {ALLOWED_VAT_RATES.map((r) => (
                          <option key={r} value={r}>
                            IVA {r}%
                          </option>
                        ))}
                      </select>
                    </div>
                    {concepts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setConcepts((prev) => prev.filter((_, i) => i !== idx))}
                        className="min-h-[40px] text-xs text-red-600 font-semibold hover:underline cursor-pointer"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                Base: <strong>{formatEuro(valuationPreview.taxable_base)}</strong> · IVA:{' '}
                <strong>{formatEuro(valuationPreview.vat_amount)}</strong>
              </span>
              <span className="text-base font-extrabold text-slate-900 dark:text-white">
                Total: {formatEuro(valuationPreview.total_amount)}
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setValuingDeca(null)}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={busyAction}>
                {busyAction ? 'Guardando...' : 'Guardar importe del servicio'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: NUEVA TARIFA */}
      <Modal
        isOpen={tariffModalOpen}
        onClose={() => setTariffModalOpen(false)}
        className="max-w-xl max-h-[90vh] overflow-y-auto p-6"
      >
        <form onSubmit={handleSaveTariff} className="space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Nueva Tarifa de Cliente</h3>
            <button type="button" onClick={() => setTariffModalOpen(false)} aria-label="Cerrar">
              <X className="w-5 h-5 text-slate-400" />
            </button>
          </div>

          {clients.length > 0 && (
            <div>
              <Label htmlFor="tar_client">Precargar cliente pagador</Label>
              <select
                id="tar_client"
                value={tariffForm.payer_company_id}
                onChange={(e) => {
                  const c = clients.find((item) => String(item.id) === e.target.value);
                  setTariffForm((prev) => ({
                    ...prev,
                    payer_company_id: e.target.value,
                    payer_name: c?.razon_social || prev.payer_name,
                    payer_nif: c?.cif || prev.payer_nif,
                    payer_address: c?.domicilio_social || prev.payer_address,
                  }));
                }}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
              >
                <option value="">-- Seleccionar cliente o rellenar manualmente --</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.razon_social} ({c.cif})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="tar_name" required>Nombre de la tarifa</Label>
              <Input
                id="tar_name"
                type="text"
                placeholder="Ej. Porte local contenedor"
                value={tariffForm.name}
                onChange={(e) => setTariffForm({ ...tariffForm, name: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="tar_unit" required>Modalidad</Label>
              <select
                id="tar_unit"
                value={tariffForm.unit}
                onChange={(e) => setTariffForm({ ...tariffForm, unit: e.target.value as TariffUnit })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
              >
                <option value="viaje">Por viaje / porte</option>
                <option value="hora">Por hora</option>
                <option value="km">Por kilómetro</option>
                <option value="tonelada">Por tonelada</option>
              </select>
            </div>
            <div>
              <Label htmlFor="tar_payer" required>Razón social cliente pagador</Label>
              <Input
                id="tar_payer"
                type="text"
                value={tariffForm.payer_name}
                onChange={(e) => setTariffForm({ ...tariffForm, payer_name: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="tar_nif" required>NIF / CIF cliente pagador</Label>
              <Input
                id="tar_nif"
                type="text"
                className="font-mono"
                value={tariffForm.payer_nif}
                onChange={(e) => setTariffForm({ ...tariffForm, payer_nif: e.target.value.toUpperCase() })}
              />
            </div>
            <div>
              <Label htmlFor="tar_price" required>Precio unitario (€)</Label>
              <Input
                id="tar_price"
                type="number"
                step="0.01"
                min="0"
                value={tariffForm.unit_price}
                onChange={(e) => setTariffForm({ ...tariffForm, unit_price: Number(e.target.value) })}
              />
            </div>
            <div>
              <Label htmlFor="tar_vat">IVA aplicable (%)</Label>
              <select
                id="tar_vat"
                value={tariffForm.vat_rate}
                onChange={(e) => setTariffForm({ ...tariffForm, vat_rate: Number(e.target.value) })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
              >
                {ALLOWED_VAT_RATES.map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="tar_from" required>Vigente desde</Label>
              <Input
                id="tar_from"
                type="date"
                value={tariffForm.valid_from}
                onChange={(e) => setTariffForm({ ...tariffForm, valid_from: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="tar_to">Vigente hasta (opcional)</Label>
              <Input
                id="tar_to"
                type="date"
                value={tariffForm.valid_to}
                onChange={(e) => setTariffForm({ ...tariffForm, valid_to: e.target.value })}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setTariffModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={busyAction}>
              {busyAction ? 'Guardando...' : 'Guardar tarifa'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: REGISTRAR COBRO / DEVOLUCIÓN */}
      <Modal
        isOpen={Boolean(paymentModalInvoice)}
        onClose={() => setPaymentModalInvoice(null)}
        className="max-w-lg p-6"
      >
        {paymentModalInvoice && (
          <form onSubmit={handleRecordPayment} className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Movimiento de cobro · {paymentModalInvoice.invoice_number}
              </h3>
              <button type="button" onClick={() => setPaymentModalInvoice(null)} aria-label="Cerrar">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="pay_type">Tipo de movimiento</Label>
                <select
                  id="pay_type"
                  value={paymentForm.entry_type}
                  onChange={(e) =>
                    setPaymentForm({ ...paymentForm, entry_type: e.target.value as PaymentEntryType })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                >
                  <option value="cobro">Cobro recibido (total o parcial)</option>
                  <option value="devolucion">Devolución / impago</option>
                  <option value="ajuste">Ajuste trazable</option>
                </select>
              </div>
              <div>
                <Label htmlFor="pay_date">Fecha</Label>
                <Input
                  id="pay_date"
                  type="date"
                  value={paymentForm.payment_date}
                  onChange={(e) => setPaymentForm({ ...paymentForm, payment_date: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="pay_amount" required>Importe (€)</Label>
                <Input
                  id="pay_amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amount: Number(e.target.value) })}
                />
              </div>
              <div>
                <Label htmlFor="pay_method">Método</Label>
                <select
                  id="pay_method"
                  value={paymentForm.method}
                  onChange={(e) =>
                    setPaymentForm({ ...paymentForm, method: e.target.value as PaymentMethodType })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                >
                  <option value="transferencia">Transferencia bancaria</option>
                  <option value="domiciliacion">Domiciliación SEPA</option>
                  <option value="pagare">Pagaré</option>
                  <option value="tarjeta_externa">Pasarela externa autorizada</option>
                  <option value="otro">Otro</option>
                </select>
              </div>
            </div>

            <div>
              <Label htmlFor="pay_ref">Referencia bancaria o justificante (no incluir claves ni nº tarjeta)</Label>
              <Input
                id="pay_ref"
                type="text"
                placeholder="Ej. TRF-2026-11-30-001"
                value={paymentForm.reference}
                onChange={(e) => setPaymentForm({ ...paymentForm, reference: e.target.value })}
              />
            </div>

            <div>
              <Label htmlFor="pay_note">Evidencia / observaciones</Label>
              <Input
                id="pay_note"
                type="text"
                placeholder="Ej. Extracto bancario verificado"
                value={paymentForm.evidence_note}
                onChange={(e) => setPaymentForm({ ...paymentForm, evidence_note: e.target.value })}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setPaymentModalInvoice(null)}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={busyAction}>
                {busyAction ? 'Registrando...' : 'Guardar movimiento'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: RECTIFICAR FACTURA */}
      <Modal
        isOpen={Boolean(rectifyModalInvoice)}
        onClose={() => setRectifyModalInvoice(null)}
        className="max-w-lg p-6"
      >
        {rectifyModalInvoice && (
          <form onSubmit={handleRectifySubmit} className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Emitir rectificativa de {rectifyModalInvoice.invoice_number}
              </h3>
              <button type="button" onClick={() => setRectifyModalInvoice(null)} aria-label="Cerrar">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              La factura original <strong>{rectifyModalInvoice.invoice_number}</strong> se conservará íntegra y quedará vinculada a la nueva factura rectificativa serie R (RD 1619/2012 art. 15).
            </p>
            <div>
              <Label htmlFor="rect_reason" required>Motivo de la rectificación</Label>
              <Input
                id="rect_reason"
                type="text"
                placeholder="Ej. Error en horas de espera facturadas"
                value={rectifyReason}
                onChange={(e) => setRectifyReason(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRectifyModalInvoice(null)}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={busyAction}>
                {busyAction ? 'Emitiendo...' : 'Emitir factura rectificativa'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL DE PLATAFORMA: CONFIRMAR REVISIÓN HUMANA Y EMISIÓN */}
      <ConfirmModal
        isOpen={Boolean(issueModalInvoice)}
        onClose={() => setIssueModalInvoice(null)}
        onConfirm={handleConfirmIssueInvoice}
        variant="primary"
        title={
          issueModalInvoice
            ? `Revisar y emitir ${issueModalInvoice.invoice_number}`
            : 'Confirmar emisión de factura'
        }
        message={
          issueModalInvoice
            ? `¿Confirmas la revisión humana y emisión interna de la factura ${issueModalInvoice.invoice_number} para ${issueModalInvoice.payer_name} por ${formatEuro(issueModalInvoice.total_amount)}? (Modo prueba: sin envío automático a la AEAT ni cargo real).`
            : ''
        }
        confirmLabel="Confirmar y emitir"
        cancelLabel="Cancelar"
        isLoading={busyAction}
      />

      {/* MODAL DE PLATAFORMA: CONFIRMAR ENVÍO DE BORRADOR A HOLDED */}
      <ConfirmModal
        isOpen={Boolean(holdedSyncModalInvoice)}
        onClose={() => setHoldedSyncModalInvoice(null)}
        onConfirm={handleConfirmSyncHolded}
        variant="warning"
        title={
          holdedSyncModalInvoice
            ? `Enviar borrador ${holdedSyncModalInvoice.invoice_number} a Holded`
            : 'Sincronizar borrador con Holded'
        }
        message={
          holdedSyncModalInvoice
            ? `Se enviará ${holdedSyncModalInvoice.invoice_number} a tu cuenta de Holded como BORRADOR (approveDoc: false), sin emisión fiscal automática ni envío a la AEAT hasta tu revisión manual en Holded.${holdedSyncModalInvoice.is_test_mode ? ' Esta factura está marcada en Modo Prueba: confirma que tu API Key de Holded corresponde a un entorno de pruebas/sandbox.' : ''}`
            : ''
        }
        confirmLabel="Enviar borrador a Holded"
        cancelLabel="Cancelar"
        isLoading={busyAction}
      />

      {/* MODAL DE PLATAFORMA: CONFIRMAR DESCARTE DE BORRADOR */}
      <ConfirmModal
        isOpen={Boolean(cancelDraftModalInvoice)}
        onClose={() => setCancelDraftModalInvoice(null)}
        onConfirm={handleConfirmCancelDraft}
        variant="danger"
        title={
          cancelDraftModalInvoice
            ? `Descartar borrador ${cancelDraftModalInvoice.invoice_number}`
            : 'Descartar borrador de factura'
        }
        message={
          cancelDraftModalInvoice
            ? `¿Seguro que quieres descartar el borrador ${cancelDraftModalInvoice.invoice_number} (${cancelDraftModalInvoice.payer_name})? Quedará marcado como anulado y sus servicios de transporte volverán a «Lista para facturar» para que puedas modificar importes o reagruparlos.`
            : ''
        }
        confirmLabel="Sí, descartar borrador"
        cancelLabel="Cancelar"
        isLoading={busyAction}
      />

      {/* MODAL DE PLATAFORMA: PASARELA DE PAGO EN MODO PRUEBA (FASE 2C) */}
      <Modal
        isOpen={Boolean(gatewayModalInvoice)}
        onClose={() => setGatewayModalInvoice(null)}
        className="max-w-2xl p-6"
      >
        {gatewayModalInvoice && (() => {
          const freshInv =
            invoices.find((i) => i.id === gatewayModalInvoice.id) || gatewayModalInvoice;
          const invoiceLinks = paymentLinks.filter((l) => l.invoice_id === freshInv.id);
          return (
            <div className="space-y-4">
              <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-violet-600" />
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    Pasarela de Pago Online · {freshInv.invoice_number}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Pagador: <strong>{freshInv.payer_name}</strong> · Pendiente actual:{' '}
                  <strong>{formatEuro(freshInv.pending_amount)}</strong>
                </p>
              </div>

              <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-amber-950 dark:text-amber-200 space-y-1">
                <p className="font-bold">
                  Modo Prueba Activo (Fase 2C) · Sin custodia de fondos (PSD2) · Cero cargos reales
                </p>
                <p>
                  Si hay clave <code className="font-mono">STRIPE_SECRET_KEY=sk_test_...</code>{' '}
                  configurada generará una sesión alojada en Stripe Checkout Test (con liquidación directa a{' '}
                  <code className="font-mono">
                    {activeCompany?.stripe_account_id || 'cuenta conectada del transportista'}
                  </code>
                  ); en caso contrario abrirá el <strong>Simulador Sandbox integrado</strong> para validar cobros totales, parciales, rechazos y devoluciones.
                </p>
              </div>

              {Number(freshInv.pending_amount) > 0 && (
                <form onSubmit={handleCreatePaymentLink} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div>
                      <Label htmlFor="gateway_amount" required>
                        Importe a solicitar en el enlace (€)
                      </Label>
                      <Input
                        id="gateway_amount"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={String(Number(freshInv.pending_amount))}
                        value={gatewayAmount}
                        onChange={(e) => setGatewayAmount(Number(e.target.value))}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" />
                      {busyAction ? 'Generando enlace...' : 'Generar enlace de pago (Prueba)'}
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={gatewayForceSandbox}
                      onChange={(e) => setGatewayForceSandbox(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
                    />
                    <span>
                      Usar el Simulador Sandbox interno de ResiGest 360 (incluso si Stripe Test está configurado)
                    </span>
                  </label>
                </form>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Enlaces generados para esta factura ({invoiceLinks.length})
                </h3>
                {invoiceLinks.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3 text-center rounded-xl bg-slate-50 dark:bg-slate-800/40">
                    Aún no se ha generado ningún enlace de cobro para esta factura.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {invoiceLinks.map((lnk) => (
                      <div
                        key={lnk.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-2 bg-slate-50/70 dark:bg-slate-800/40"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge
                              variant="light"
                              color={
                                lnk.status === 'completado'
                                  ? 'success'
                                  : lnk.status === 'fallido' || lnk.status === 'reembolsado'
                                    ? 'error'
                                    : lnk.status === 'activo'
                                      ? 'info'
                                      : 'light'
                              }
                            >
                              {lnk.status.toUpperCase()}
                            </Badge>
                            <span className="font-mono font-bold text-slate-900 dark:text-white">
                              {formatEuro(lnk.amount)}
                            </span>
                            <span className="text-slate-500">
                              · {lnk.provider === 'stripe_test' ? 'Stripe Checkout Test' : 'Sandbox Integrado'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(lnk.status === 'activo' || lnk.status === 'fallido' || lnk.status === 'completado') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPaymentUrl(lnk.checkout_url)}
                                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 font-semibold cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  Copiar
                                </button>
                                <a
                                  href={lnk.checkout_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  Abrir pasarela
                                </a>
                              </>
                            )}
                            {(lnk.status === 'activo' || lnk.status === 'fallido') && (
                              <button
                                type="button"
                                onClick={() => setLinkToCancel(lnk)}
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 font-semibold cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                Cancelar
                              </button>
                            )}
                          </div>
                        </div>
                        {lnk.last_error && (
                          <p className="text-[11px] text-rose-600 dark:text-rose-400">
                            Último fallo registrado: {lnk.last_error}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setGatewayModalInvoice(null)}
                >
                  Cerrar
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* MODAL DE PLATAFORMA: CONFIRMAR CANCELACIÓN DE ENLACE DE PAGO */}
      <ConfirmModal
        isOpen={Boolean(linkToCancel)}
        onClose={() => setLinkToCancel(null)}
        onConfirm={handleConfirmCancelPaymentLink}
        variant="danger"
        title="Cancelar enlace de pago de prueba"
        message={
          linkToCancel
            ? `¿Seguro que deseas invalidar este enlace de pago por ${formatEuro(linkToCancel.amount)}? El saldo pendiente de la factura no se alterará y podrás generar otro enlace cuando quieras.`
            : ''
        }
        confirmLabel="Sí, cancelar enlace"
        cancelLabel="Volver"
        isLoading={busyAction}
      />

      {/* MODAL DE PLATAFORMA: CONFIRMAR ELIMINACIÓN DE TARIFA */}
      <ConfirmModal
        isOpen={Boolean(deleteTariffModal)}
        onClose={() => setDeleteTariffModal(null)}
        onConfirm={handleConfirmDeleteTariff}
        variant="danger"
        title="Eliminar tarifa de transporte"
        message={
          deleteTariffModal
            ? `¿Seguro que quieres eliminar la tarifa «${deleteTariffModal.name}» (${deleteTariffModal.payer_name})? Las facturas o servicios ya valorados conservarán sus importes intactos.`
            : ''
        }
        confirmLabel="Sí, eliminar tarifa"
        cancelLabel="Cancelar"
        isLoading={busyAction}
      />
    </div>
  );
}
