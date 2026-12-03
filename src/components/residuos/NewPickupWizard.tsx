'use client';

// ==============================================================================
// RESIGEST 360 - ASISTENTE DE NUEVA RECOGIDA (6 PASOS) (TR-02, TR-03, TR-07)
// Recorrido guiado móvil/escritorio para preparar recogidas, validar requisitos
// documentales con responsable explícito y emitir DeCA con clave idempotente.
// ==============================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  MapPin,
  Package,
  Building2,
  Truck,
  FileCheck2,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Star,
  AlertTriangle,
  ShieldAlert,
  HelpCircle,
  Info,
  Plus,
  Trash2,
} from 'lucide-react';
import { useTenant } from '@/context/TenantContext';
import { useFormDraft } from '@/hooks/useFormDraft';
import { generateIdempotencyKey } from '@/lib/draftStorage';
import { toast } from '@/context/ToastContext';
import { companyService } from '@/services/companyService';
import fleetService from '@/services/fleetService';
import { decaService } from '@/services/decaService';
import carrierFavoriteService, {
  buildPickupPayloadFromFavorite,
  buildRepeatPayloadFromDeca,
  type CarrierServiceFavorite,
} from '@/services/carrierFavoriteService';
import {
  getDriverComplianceAlerts,
  getVehicleComplianceAlerts,
} from '@/lib/validations/fleetValidation';
import { evaluatePickupCompliance } from '@/lib/validations/pickupCompliance';
import ProvinceMunicipalityFields from '@/components/form/ProvinceMunicipalityFields';
import LerSelector from '@/components/residuos/LerSelector';
import Input from '@/components/form/input/InputField';
import Label from '@/components/form/Label';
import Button from '@/components/ui/button/Button';
import { ConfirmModal } from '@/components/ui/modal/ConfirmModal';
import type { DecaFormData } from '@/types/deca';
import type { CarrierDriver, CarrierVehicle, Company } from '@/types/wasteManagement';

const STEPS = [
  { id: 1, title: 'Dónde recoges', shortTitle: 'Origen', icon: MapPin },
  { id: 2, title: 'Qué recoges', shortTitle: 'Residuo', icon: Package },
  { id: 3, title: 'Dónde lo llevas', shortTitle: 'Destino', icon: Building2 },
  { id: 4, title: 'Con qué vehículo', shortTitle: 'Vehículo', icon: Truck },
  { id: 5, title: 'Preparar documentación', shortTitle: 'Docs', icon: FileCheck2 },
  { id: 6, title: 'Revisar y guardar', shortTitle: 'Guardar', icon: CheckCircle2 },
] as const;

interface WizardDraftPayload {
  step: number;
  formData: Partial<DecaFormData>;
  destinationVerifiedInCatalog: boolean;
  compositionDoubt: boolean;
  saveAsFavorite: boolean;
  favoriteName: string;
}

export default function NewPickupWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const favoriteIdParam = searchParams.get('favoriteId');
  const repeatDecaIdParam = searchParams.get('repeatDecaId');

  const { tenant, activeCompany, activeCompanyId, perfilOperativo, isPlatformAdmin } = useTenant();

  const [step, setStep] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [vehicles, setVehicles] = useState<CarrierVehicle[]>([]);
  const [drivers, setDrivers] = useState<CarrierDriver[]>([]);
  const [favorites, setFavorites] = useState<CarrierServiceFavorite[]>([]);

  const [destinationVerifiedInCatalog, setDestinationVerifiedInCatalog] = useState(false);
  const [compositionDoubt, setCompositionDoubt] = useState(false);
  const [saveAsFavorite, setSaveAsFavorite] = useState(false);
  const [favoriteName, setFavoriteName] = useState('');
  const [sourceOriginInfo, setSourceOriginInfo] = useState<string | null>(null);
  const [favoriteToDelete, setFavoriteToDelete] = useState<CarrierServiceFavorite | null>(null);
  const [deletingFavorite, setDeletingFavorite] = useState(false);
  const [showQuickAddClient, setShowQuickAddClient] = useState(false);
  const [quickClientSaving, setQuickClientSaving] = useState(false);
  const [quickClient, setQuickClient] = useState({
    razon_social: '',
    cif: '',
    domicilio_social: '',
    municipio_social: '',
    provincia_social: '',
    tipo_empresa: 'productor' as 'productor' | 'gestor',
    nima: '',
  });

  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey('pickup'));
  const todayIso = useMemo(() => new Date().toISOString().split('T')[0], []);

  const [formData, setFormData] = useState<Partial<DecaFormData>>({
    cargador_razon_social: '',
    cargador_nif: '',
    cargador_domicilio: '',
    cargador_municipio: '',
    cargador_provincia: '',
    transportista_razon_social: '',
    transportista_nif: '',
    transportista_autorizacion: '',
    transportista_nima: '',
    origen_direccion: '',
    origen_municipio: '',
    origen_provincia: '',
    origen_nima: '',
    destino_direccion: '',
    destino_municipio: '',
    destino_provincia: '',
    destino_nima: '',
    naturaleza_mercancia: '',
    codigo_ler: '',
    descripcion_ler: '',
    es_residuo_peligroso: false,
    peso_kg: undefined,
    matricula_tractora: '',
    matricula_remolque: '',
    conductor_nombre: '',
    conductor_dni: '',
    numero_di: '',
    fecha_transporte: todayIso,
    estado: 'vigente',
    observaciones_reservas: '',
  });

  const draftValue: WizardDraftPayload = useMemo(
    () => ({
      step,
      formData,
      destinationVerifiedInCatalog,
      compositionDoubt,
      saveAsFavorite,
      favoriteName,
    }),
    [step, formData, destinationVerifiedInCatalog, compositionDoubt, saveAsFavorite, favoriteName]
  );

  const isDirty = Boolean(
    !loading &&
      (formData.cargador_razon_social?.trim() ||
        formData.origen_direccion?.trim() ||
        formData.naturaleza_mercancia?.trim() ||
        formData.destino_direccion?.trim() ||
        (formData.peso_kg && Number(formData.peso_kg) > 0))
  );

  // Desactivar restauración automática de borrador si se abrió explícitamente desde un favorito o repetición
  const draftEnabled = !loading && !favoriteIdParam && !repeatDecaIdParam;

  const { hasRestoredDraft, restoredAt, discardDraft, clearDraft } = useFormDraft<WizardDraftPayload>({
    userId: tenant?.userId,
    companyId: activeCompanyId,
    formKey: 'pickup_wizard',
    enabled: draftEnabled,
    value: draftValue,
    isDirty,
    onRestore: (draft) => {
      if (draft.formData) {
        const nonEmptyDraftFields = Object.fromEntries(
          Object.entries(draft.formData).filter(([, v]) => v !== '' && v !== undefined)
        ) as Partial<DecaFormData>;
        setFormData((prev) => ({ ...prev, ...nonEmptyDraftFields }));
      }
      if (draft.step && draft.step >= 1 && draft.step <= 6) {
        setStep(draft.step);
      }
      setDestinationVerifiedInCatalog(Boolean(draft.destinationVerifiedInCatalog));
      setCompositionDoubt(Boolean(draft.compositionDoubt));
      setSaveAsFavorite(Boolean(draft.saveAsFavorite));
      setFavoriteName(draft.favoriteName || '');
    },
  });

  useEffect(() => {
    setShowQuickAddClient(false);
  }, [step]);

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

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        setLoading(true);
        const [comps, vehs, drvs, favs] = await Promise.all([
          companyService.getAll().catch(() => [] as Company[]),
          fleetService.getVehicles({ companyId: activeCompanyId }).catch(() => [] as CarrierVehicle[]),
          fleetService.getDrivers({ companyId: activeCompanyId }).catch(() => [] as CarrierDriver[]),
          carrierFavoriteService.getAll(activeCompanyId).catch(() => [] as CarrierServiceFavorite[]),
        ]);
        if (cancelled) return;
        setCompanies(comps);
        setVehicles(vehs);
        setDrivers(drvs);
        setFavorites(favs);

        const defaultCarrierPatch: Partial<DecaFormData> = {
          company_id: activeCompany?.id ?? activeCompanyId ?? undefined,
          transportista_razon_social: activeCompany?.razon_social || activeCompany?.nombre_comercial || '',
          transportista_nif: activeCompany?.cif || '',
          transportista_autorizacion:
            activeCompany?.numero_autorizacion || activeCompany?.numero_inscripcion || '',
          transportista_nima: activeCompany?.nima || '',
          transportista_domicilio:
            activeCompany?.domicilio_social || activeCompany?.domicilio_instalacion || '',
          transportista_municipio:
            activeCompany?.municipio_social || activeCompany?.municipio_instalacion || '',
          transportista_provincia:
            activeCompany?.provincia_social || activeCompany?.provincia_instalacion || '',
          matricula_tractora: vehs[0]?.matricula || activeCompany?.matricula || '',
          matricula_remolque: vehs[0]?.remolque_habitual || '',
          conductor_nombre: drvs[0]?.nombre || activeCompany?.persona_contacto || '',
          conductor_dni: drvs[0]?.dni || '',
          conductor_telefono: drvs[0]?.telefono || '',
          fecha_transporte: todayIso,
        };

        if (favoriteIdParam) {
          const fav = favs.find((f) => String(f.id) === favoriteIdParam);
          if (fav) {
            setFormData((prev) => ({
              ...prev,
              ...defaultCarrierPatch,
              ...buildPickupPayloadFromFavorite(fav, todayIso),
            }));
            setSourceOriginInfo(`Precargado desde favorito «${fav.nombre}»`);
            setDestinationVerifiedInCatalog(Boolean(fav.destino_nima));
            setStep(2);
            return;
          }
        }

        if (repeatDecaIdParam) {
          const prevDeca = await decaService.getById(Number(repeatDecaIdParam)).catch(() => null);
          if (prevDeca && !cancelled) {
            setFormData((prev) => ({
              ...prev,
              ...defaultCarrierPatch,
              ...buildRepeatPayloadFromDeca(prevDeca, todayIso),
            }));
            setSourceOriginInfo(
              `Repetición de ${prevDeca.numero_deca} (sin copiar firmas, fechas anteriores ni identificadores cerrados)`
            );
            setDestinationVerifiedInCatalog(Boolean(prevDeca.destino_nima));
            setStep(2);
            return;
          }
        }

        setFormData((prev) => ({
          ...prev,
          ...defaultCarrierPatch,
          matricula_tractora: prev.matricula_tractora || defaultCarrierPatch.matricula_tractora,
          conductor_nombre: prev.conductor_nombre || defaultCarrierPatch.conductor_nombre,
        }));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [activeCompany, activeCompanyId, favoriteIdParam, repeatDecaIdParam, todayIso]);

  const clientCompanies = useMemo(
    () =>
      companies.filter(
        (c) => !activeCompany?.cif || c.cif?.toUpperCase() !== activeCompany.cif.toUpperCase()
      ),
    [companies, activeCompany]
  );

  const matchedDriver = drivers.find(
    (d) =>
      formData.conductor_nombre &&
      d.nombre.trim().toLowerCase() === formData.conductor_nombre.trim().toLowerCase()
  );
  const matchedVehicle = vehicles.find(
    (v) =>
      formData.matricula_tractora &&
      v.matricula.replace(/\s+/g, '').toUpperCase() ===
        formData.matricula_tractora.replace(/\s+/g, '').toUpperCase()
  );

  const fleetAlerts = useMemo(
    () => [
      ...(matchedVehicle ? getVehicleComplianceAlerts(matchedVehicle) : []),
      ...(matchedDriver ? getDriverComplianceAlerts(matchedDriver) : []),
    ],
    [matchedVehicle, matchedDriver]
  );

  const evaluation = useMemo(
    () =>
      evaluatePickupCompliance({
        formData,
        perfilOperativo,
        roles: activeCompany?.roles,
        isAdmin: isPlatformAdmin,
        fleetAlerts,
        destinationVerifiedInCatalog,
        compositionDoubt,
      }),
    [
      formData,
      perfilOperativo,
      activeCompany?.roles,
      isPlatformAdmin,
      fleetAlerts,
      destinationVerifiedInCatalog,
      compositionDoubt,
    ]
  );

  const handleSelectClient = (companyIdStr: string) => {
    const comp = clientCompanies.find((c) => String(c.id) === companyIdStr);
    if (!comp) return;
    setFormData((prev) => ({
      ...prev,
      cargador_razon_social: comp.razon_social || comp.nombre_comercial || '',
      cargador_nif: comp.cif || '',
      cargador_domicilio: comp.domicilio_social || comp.domicilio_instalacion || '',
      cargador_municipio: comp.municipio_social || comp.municipio_instalacion || '',
      cargador_provincia: comp.provincia_social || comp.provincia_instalacion || '',
      cargador_codigo_postal: comp.codigo_postal_social || comp.codigo_postal_instalacion || '',
      origen_direccion: comp.domicilio_instalacion || comp.domicilio_social || '',
      origen_municipio: comp.municipio_instalacion || comp.municipio_social || '',
      origen_provincia: comp.provincia_instalacion || comp.provincia_social || '',
      origen_nima: comp.nima || '',
    }));
    const updatedStr = comp.updated_at
      ? new Date(comp.updated_at).toLocaleDateString('es-ES')
      : 'sin fecha de revisión';
    setSourceOriginInfo(`Cliente recuperado de tu directorio · última actualización: ${updatedStr}`);
  };

  const handleSelectDestinationCompany = (companyIdStr: string) => {
    const comp = clientCompanies.find((c) => String(c.id) === companyIdStr);
    if (!comp) return;
    setFormData((prev) => ({
      ...prev,
      destino_direccion: comp.domicilio_instalacion || comp.domicilio_social || '',
      destino_municipio: comp.municipio_instalacion || comp.municipio_social || '',
      destino_provincia: comp.provincia_instalacion || comp.provincia_social || '',
      destino_codigo_postal: comp.codigo_postal_instalacion || comp.codigo_postal_social || '',
      destino_nima: comp.nima || '',
    }));
    setDestinationVerifiedInCatalog(Boolean(comp.nima));
  };

  const handleQuickAddCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickClient.razon_social.trim() || !quickClient.cif.trim() || !quickClient.domicilio_social.trim()) {
      toast.warning('Indica razón social, CIF/NIF y dirección para guardar el contacto.');
      return;
    }
    try {
      setQuickClientSaving(true);
      const created = await companyService.create({
        razon_social: quickClient.razon_social.trim(),
        cif: quickClient.cif.trim().toUpperCase(),
        tipo_empresa: quickClient.tipo_empresa,
        roles: [quickClient.tipo_empresa === 'gestor' ? 'gestor' : 'cliente'],
        nima: quickClient.nima.trim() || undefined,
        domicilio_social: quickClient.domicilio_social.trim(),
        municipio_social: quickClient.municipio_social.trim() || undefined,
        provincia_social: quickClient.provincia_social.trim() || undefined,
        domicilio_instalacion: quickClient.domicilio_social.trim(),
        municipio_instalacion: quickClient.municipio_social.trim() || undefined,
        provincia_instalacion: quickClient.provincia_social.trim() || undefined,
        is_my_company: false,
      } as any);
      setCompanies((prev) => [created, ...prev]);
      if (step === 1) {
        setFormData((prev) => ({
          ...prev,
          cargador_razon_social: created.razon_social,
          cargador_nif: created.cif,
          cargador_domicilio: created.domicilio_social || '',
          cargador_municipio: created.municipio_social || '',
          cargador_provincia: created.provincia_social || '',
          origen_direccion: created.domicilio_instalacion || created.domicilio_social || '',
          origen_municipio: created.municipio_instalacion || created.municipio_social || '',
          origen_provincia: created.provincia_instalacion || created.provincia_social || '',
          origen_nima: created.nima || '',
        }));
      } else if (step === 3) {
        setFormData((prev) => ({
          ...prev,
          destino_direccion: created.domicilio_instalacion || created.domicilio_social || '',
          destino_municipio: created.municipio_instalacion || created.municipio_social || '',
          destino_provincia: created.provincia_instalacion || created.provincia_social || '',
          destino_nima: created.nima || '',
        }));
        setDestinationVerifiedInCatalog(Boolean(created.nima));
      }
      setQuickClient({
        razon_social: '',
        cif: '',
        domicilio_social: '',
        municipio_social: '',
        provincia_social: '',
        tipo_empresa: step === 3 ? 'gestor' : 'productor',
        nima: '',
      });
      setShowQuickAddClient(false);
      toast.success(`Contacto «${created.razon_social}» guardado y aplicado.`);
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo guardar el contacto.');
    } finally {
      setQuickClientSaving(false);
    }
  };

  const handleConfirmAndSave = async () => {
    if (submitting) return;
    if (!evaluation.canIssueDeca) {
      toast.error('Hay bloqueos obligatorios pendientes. Revisa el Paso 5 antes de guardar.');
      setStep(5);
      return;
    }

    try {
      setSubmitting(true);
      const createdDeca = await decaService.create({
        ...(formData as DecaFormData),
        company_id: activeCompany?.id ?? activeCompanyId ?? undefined,
        idempotency_key: idempotencyKeyRef.current,
      });

      if (saveAsFavorite && activeCompanyId) {
        const label =
          favoriteName.trim() ||
          `${formData.cargador_razon_social} → ${formData.destino_municipio || 'Destino'}`;
        await carrierFavoriteService
          .create({
            company_id: activeCompanyId,
            nombre: label,
            cargador_razon_social: formData.cargador_razon_social || '',
            cargador_nif: formData.cargador_nif || '',
            cargador_domicilio: formData.cargador_domicilio || '',
            cargador_municipio: formData.cargador_municipio || null,
            cargador_provincia: formData.cargador_provincia || null,
            origen_direccion: formData.origen_direccion || '',
            origen_municipio: formData.origen_municipio || '',
            origen_provincia: formData.origen_provincia || '',
            origen_nima: formData.origen_nima || null,
            destino_direccion: formData.destino_direccion || '',
            destino_municipio: formData.destino_municipio || '',
            destino_provincia: formData.destino_provincia || '',
            destino_nima: formData.destino_nima || null,
            naturaleza_mercancia: formData.naturaleza_mercancia || '',
            codigo_ler: formData.codigo_ler || null,
            descripcion_ler: formData.descripcion_ler || null,
            es_residuo_peligroso: Boolean(formData.es_residuo_peligroso),
            peso_habitual_kg: formData.peso_kg ? Number(formData.peso_kg) : null,
            vehicle_id: matchedVehicle?.id ?? null,
            driver_id: matchedDriver?.id ?? null,
            matricula_tractora: formData.matricula_tractora || null,
            matricula_remolque: formData.matricula_remolque || null,
            conductor_nombre: formData.conductor_nombre || null,
            conductor_dni: formData.conductor_dni || null,
          })
          .catch(() => {
            toast.warning('El DeCA se emitió correctamente, pero no se pudo guardar el favorito.');
          });
      }

      clearDraft();
      idempotencyKeyRef.current = generateIdempotencyKey('pickup');
      toast.success(`Recogida confirmada: DeCA ${createdDeca.numero_deca} emitido.`);
      router.push(`/mobile/deca/${createdDeca.token}`);
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo emitir la recogida.');
    } finally {
      setSubmitting(false);
    }
  };

  const findingBadge = (level: string) => {
    switch (level) {
      case 'bloqueo':
        return {
          box: 'border-red-200 bg-red-50/80 dark:border-red-900/60 dark:bg-red-950/30 text-red-900 dark:text-red-200',
          label: 'Bloqueo obligatorio',
          icon: <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />,
        };
      case 'advertencia':
        return {
          box: 'border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200',
          label: 'Advertencia de revisión',
          icon: <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />,
        };
      case 'pendiente_verificar':
        return {
          box: 'border-sky-200 bg-sky-50/80 dark:border-sky-900/60 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200',
          label: 'Dato pendiente de verificar',
          icon: <HelpCircle className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />,
        };
      default:
        return {
          box: 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60 text-slate-800 dark:text-slate-200',
          label: 'Recomendación',
          icon: <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />,
        };
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto py-12 text-center text-sm text-slate-500">
        Preparando asistente de nueva recogida...
      </div>
    );
  }

  return (
    <div data-tour="pickup-wizard-header" className="max-w-3xl mx-auto space-y-5 pb-20">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Nueva recogida
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Asistente guiado en 6 pasos con autoguardado y comprobación documental.
          </p>
        </div>
        <Link
          href="/transporte"
          className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver a Vista Conductor
        </Link>
      </div>

      {/* Recuperación de borrador */}
      {hasRestoredDraft && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/30 px-4 py-3 text-xs text-sky-900 dark:text-sky-200">
          <span>
            <strong>Borrador recuperado</strong>
            {restoredAt
              ? ` (${new Date(restoredAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })})`
              : ''}
            : puedes continuar exactamente donde lo dejaste.
          </span>
          <button
            type="button"
            onClick={() => {
              discardDraft();
              window.location.reload();
            }}
            className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 font-semibold text-sky-800 dark:text-sky-200"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Descartar borrador
          </button>
        </div>
      )}

      {/* Favoritos rápidos en Paso 1 */}
      {step === 1 && favorites.length > 0 && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
            <Star className="w-4 h-4 text-amber-500" />
            <span>Repetir recogida habitual en 1 toque</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {favorites.slice(0, 6).map((fav) => (
              <div
                key={fav.id}
                className="inline-flex items-stretch rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 overflow-hidden hover:border-amber-400 transition"
              >
                <button
                  type="button"
                  onClick={() => {
                    setFormData((prev) => ({
                      ...prev,
                      ...buildPickupPayloadFromFavorite(fav, todayIso),
                    }));
                    setSourceOriginInfo(`Favorito «${fav.nombre}» aplicado (revisa fecha y peso)`);
                    setDestinationVerifiedInCatalog(Boolean(fav.destino_nima));
                    setStep(2);
                  }}
                  className="min-h-[44px] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  {fav.nombre}
                </button>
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

      {/* Indicador de 6 pasos */}
      <nav aria-label="Progreso de nueva recogida" className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {STEPS.map((s) => {
          const Icon = s.icon;
          const active = step === s.id;
          const completed = step > s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 p-2 rounded-xl border text-[11px] font-semibold transition cursor-pointer ${
                active
                  ? 'border-brand-600 bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300'
                  : completed
                    ? 'border-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full">
                {s.id}. {s.shortTitle}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Cuerpo del paso activo */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            Paso {step} de 6: {STEPS[step - 1].title}
          </h2>
          <span className="text-[11px] font-medium text-slate-400">
            Autoguardado activo
          </span>
        </div>

        {sourceOriginInfo && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
            {sourceOriginInfo}
          </div>
        )}

        {/* PASO 1: DÓNDE RECOGES */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex-1 min-w-[220px]">
                <Label htmlFor="wizard_client_select">Cliente / Cargador habitual</Label>
                <select
                  id="wizard_client_select"
                  defaultValue=""
                  onChange={(e) => handleSelectClient(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-800 dark:text-slate-100"
                >
                  <option value="">-- Seleccionar cliente registrado --</option>
                  {clientCompanies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.razon_social || c.nombre_comercial} ({c.cif})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickClient((prev) => ({ ...prev, tipo_empresa: 'productor' }));
                  setShowQuickAddClient((v) => !v);
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-brand-300 dark:border-brand-700 bg-brand-50/60 dark:bg-brand-950/30 text-xs font-semibold text-brand-700 dark:text-brand-300 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Nuevo cliente rápido
              </button>
            </div>

            {showQuickAddClient && (
              <div className="rounded-xl border border-brand-200 dark:border-brand-800 bg-brand-50/40 dark:bg-brand-950/20 p-4 space-y-3">
                <p className="text-xs font-bold text-brand-900 dark:text-brand-200">
                  Guardar nuevo cliente en tu directorio (sin salir del asistente)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    type="text"
                    placeholder="Razón social *"
                    value={quickClient.razon_social}
                    onChange={(e) => setQuickClient({ ...quickClient, razon_social: e.target.value })}
                  />
                  <Input
                    type="text"
                    placeholder="CIF / NIF *"
                    value={quickClient.cif}
                    onChange={(e) => setQuickClient({ ...quickClient, cif: e.target.value.toUpperCase() })}
                  />
                  <Input
                    type="text"
                    placeholder="Dirección de recogida *"
                    value={quickClient.domicilio_social}
                    onChange={(e) => setQuickClient({ ...quickClient, domicilio_social: e.target.value })}
                  />
                  <Input
                    type="text"
                    placeholder="NIMA (opcional)"
                    value={quickClient.nima}
                    onChange={(e) => setQuickClient({ ...quickClient, nima: e.target.value })}
                  />
                </div>
                <ProvinceMunicipalityFields
                  provincia={quickClient.provincia_social}
                  municipio={quickClient.municipio_social}
                  onChange={({ provincia, municipio }) =>
                    setQuickClient((prev) => ({
                      ...prev,
                      provincia_social: provincia,
                      municipio_social: municipio,
                    }))
                  }
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowQuickAddClient(false)}>
                    Cancelar
                  </Button>
                  <Button type="button" size="sm" disabled={quickClientSaving} onClick={handleQuickAddCompany}>
                    {quickClientSaving ? 'Guardando...' : 'Guardar y usar'}
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="wiz_cargador_razon" required>Razón social del cliente / cargador</Label>
                <Input
                  id="wiz_cargador_razon"
                  type="text"
                  value={formData.cargador_razon_social || ''}
                  onChange={(e) => setFormData({ ...formData, cargador_razon_social: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="wiz_cargador_nif" required>NIF / CIF del cliente</Label>
                <Input
                  id="wiz_cargador_nif"
                  type="text"
                  className="font-mono"
                  value={formData.cargador_nif || ''}
                  onChange={(e) => setFormData({ ...formData, cargador_nif: e.target.value.toUpperCase() })}
                />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="wiz_cargador_dom" required>Domicilio del cargador</Label>
                <Input
                  id="wiz_cargador_dom"
                  type="text"
                  value={formData.cargador_domicilio || ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    setFormData((prev) => ({
                      ...prev,
                      cargador_domicilio: v,
                      origen_direccion: prev.origen_direccion || v,
                    }));
                  }}
                />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="wiz_origen_dir" required>Dirección exacta del punto de carga (Origen)</Label>
                <Input
                  id="wiz_origen_dir"
                  type="text"
                  value={formData.origen_direccion || ''}
                  onChange={(e) => setFormData({ ...formData, origen_direccion: e.target.value })}
                />
              </div>
            </div>

            <ProvinceMunicipalityFields
              provincia={formData.origen_provincia || ''}
              municipio={formData.origen_municipio || ''}
              onChange={({ provincia, municipio }) =>
                setFormData((prev) => ({
                  ...prev,
                  origen_provincia: provincia,
                  origen_municipio: municipio,
                  cargador_provincia: prev.cargador_provincia || provincia,
                  cargador_municipio: prev.cargador_municipio || municipio,
                }))
              }
              provinciaRequired
              municipioRequired
            />
          </div>
        )}

        {/* PASO 2: QUÉ RECOGES */}
        {step === 2 && (
          <div className="space-y-4">
            <div>
              <Label htmlFor="wiz_mercancia" required>Descripción comprensible del residuo o mercancía</Label>
              <Input
                id="wiz_mercancia"
                type="text"
                placeholder="Ej. Palets de madera usados / Chatarra férrica / Envases plásticos"
                value={formData.naturaleza_mercancia || ''}
                onChange={(e) => setFormData({ ...formData, naturaleza_mercancia: e.target.value })}
              />
            </div>

            <div>
              <Label htmlFor="wiz_ler">Código LER (solo si está comprobado para este origen)</Label>
              <LerSelector
                id="wiz_ler"
                value={formData.codigo_ler || ''}
                onChange={(code, wasteType) =>
                  setFormData((prev) => ({
                    ...prev,
                    codigo_ler: code,
                    descripcion_ler: wasteType?.descripcion || prev.descripcion_ler || '',
                    es_residuo_peligroso:
                      wasteType?.categoria === 'peligroso' || code.includes('*'),
                    naturaleza_mercancia: prev.naturaleza_mercancia || wasteType?.descripcion || '',
                  }))
                }
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={compositionDoubt}
                onChange={(e) => setCompositionDoubt(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded"
              />
              <span>
                Tengo dudas sobre la composición o peligrosidad del residuo (marcar para escalar al productor/operador antes de iniciar el traslado).
              </span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="wiz_peso" required>Peso estimado (kg)</Label>
                <Input
                  id="wiz_peso"
                  type="number"
                  min="1"
                  step="any"
                  placeholder="Ej. 1500"
                  value={formData.peso_kg ?? ''}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      peso_kg: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                />
              </div>
              <div>
                <Label htmlFor="wiz_fecha" required>Fecha de recogida</Label>
                <Input
                  id="wiz_fecha"
                  type="date"
                  value={formData.fecha_transporte || todayIso}
                  onChange={(e) => setFormData({ ...formData, fecha_transporte: e.target.value })}
                />
              </div>
            </div>
          </div>
        )}

        {/* PASO 3: DÓNDE LO LLEVAS */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex-1 min-w-[220px]">
                <Label htmlFor="wizard_dest_select">Instalación de destino habitual</Label>
                <select
                  id="wizard_dest_select"
                  defaultValue=""
                  onChange={(e) => handleSelectDestinationCompany(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-800 dark:text-slate-100"
                >
                  <option value="">-- Seleccionar destino guardado --</option>
                  {clientCompanies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.razon_social || c.nombre_comercial} {c.nima ? `· NIMA ${c.nima}` : '(sin NIMA verificado)'}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickClient((prev) => ({ ...prev, tipo_empresa: 'gestor' }));
                  setShowQuickAddClient((v) => !v);
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-brand-300 dark:border-brand-700 bg-brand-50/60 dark:bg-brand-950/30 text-xs font-semibold text-brand-700 dark:text-brand-300 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Nuevo destino rápido
              </button>
            </div>

            {showQuickAddClient && (
              <div className="rounded-xl border border-brand-200 dark:border-brand-800 bg-brand-50/40 dark:bg-brand-950/20 p-4 space-y-3">
                <p className="text-xs font-bold text-brand-900 dark:text-brand-200">
                  Guardar instalación de destino en tu directorio
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    type="text"
                    placeholder="Razón social del gestor / destino *"
                    value={quickClient.razon_social}
                    onChange={(e) => setQuickClient({ ...quickClient, razon_social: e.target.value })}
                  />
                  <Input
                    type="text"
                    placeholder="CIF / NIF *"
                    value={quickClient.cif}
                    onChange={(e) => setQuickClient({ ...quickClient, cif: e.target.value.toUpperCase() })}
                  />
                  <Input
                    type="text"
                    placeholder="Dirección de entrega *"
                    value={quickClient.domicilio_social}
                    onChange={(e) => setQuickClient({ ...quickClient, domicilio_social: e.target.value })}
                  />
                  <Input
                    type="text"
                    placeholder="NIMA de instalación (si se conoce)"
                    value={quickClient.nima}
                    onChange={(e) => setQuickClient({ ...quickClient, nima: e.target.value })}
                  />
                </div>
                <ProvinceMunicipalityFields
                  provincia={quickClient.provincia_social}
                  municipio={quickClient.municipio_social}
                  onChange={({ provincia, municipio }) =>
                    setQuickClient((prev) => ({
                      ...prev,
                      provincia_social: provincia,
                      municipio_social: municipio,
                    }))
                  }
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowQuickAddClient(false)}>
                    Cancelar
                  </Button>
                  <Button type="button" size="sm" disabled={quickClientSaving} onClick={handleQuickAddCompany}>
                    {quickClientSaving ? 'Guardando...' : 'Guardar y usar'}
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Label htmlFor="wiz_dest_dir" required>Dirección de entrega (Destino)</Label>
                <Input
                  id="wiz_dest_dir"
                  type="text"
                  value={formData.destino_direccion || ''}
                  onChange={(e) => {
                    setFormData({ ...formData, destino_direccion: e.target.value });
                    setDestinationVerifiedInCatalog(false);
                  }}
                />
              </div>
              <div>
                <Label htmlFor="wiz_dest_nima">NIMA de la instalación de destino (opcional)</Label>
                <Input
                  id="wiz_dest_nima"
                  type="text"
                  className="font-mono"
                  placeholder="10 dígitos si consta"
                  value={formData.destino_nima || ''}
                  onChange={(e) => setFormData({ ...formData, destino_nima: e.target.value })}
                />
              </div>
              <div className="flex items-end pb-1">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                    destinationVerifiedInCatalog
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300'
                  }`}
                >
                  {destinationVerifiedInCatalog
                    ? 'NIMA recuperado de ficha guardada (cobertura R/D sujeta a contrato)'
                    : 'Información aportada manualmente · cobertura ambiental pendiente de verificar'}
                </span>
              </div>
            </div>

            <ProvinceMunicipalityFields
              provincia={formData.destino_provincia || ''}
              municipio={formData.destino_municipio || ''}
              onChange={({ provincia, municipio }) =>
                setFormData((prev) => ({
                  ...prev,
                  destino_provincia: provincia,
                  destino_municipio: municipio,
                }))
              }
              provinciaRequired
              municipioRequired
            />
          </div>
        )}

        {/* PASO 4: CON QUÉ VEHÍCULO */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="wiz_vehicle_select">Vehículo de Mi Flota</Label>
                <select
                  id="wiz_vehicle_select"
                  value={matchedVehicle ? String(matchedVehicle.id) : ''}
                  onChange={(e) => {
                    const v = vehicles.find((item) => String(item.id) === e.target.value);
                    if (!v) return;
                    setFormData((prev) => ({
                      ...prev,
                      matricula_tractora: v.matricula,
                      matricula_remolque: v.remolque_habitual || prev.matricula_remolque || '',
                    }));
                  }}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
                >
                  <option value="">-- Seleccionar vehículo --</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.matricula} ({v.tipo}){v.tiene_adr ? ' · ADR' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="wiz_driver_select">Conductor habitual</Label>
                <select
                  id="wiz_driver_select"
                  value={matchedDriver ? String(matchedDriver.id) : ''}
                  onChange={(e) => {
                    const d = drivers.find((item) => String(item.id) === e.target.value);
                    if (!d) return;
                    setFormData((prev) => ({
                      ...prev,
                      conductor_nombre: d.nombre,
                      conductor_dni: d.dni || '',
                      conductor_telefono: d.telefono || '',
                      matricula_tractora: d.vehiculo_asignado || prev.matricula_tractora || '',
                      matricula_remolque: d.remolque_asignado || prev.matricula_remolque || '',
                    }));
                  }}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
                >
                  <option value="">-- Seleccionar conductor --</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nombre} {d.vehiculo_asignado ? `(${d.vehiculo_asignado})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="wiz_matricula" required>Matrícula tractora</Label>
                <Input
                  id="wiz_matricula"
                  type="text"
                  className="font-mono uppercase"
                  value={formData.matricula_tractora || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, matricula_tractora: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div>
                <Label htmlFor="wiz_remolque">Matrícula remolque (opcional)</Label>
                <Input
                  id="wiz_remolque"
                  type="text"
                  className="font-mono uppercase"
                  value={formData.matricula_remolque || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, matricula_remolque: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div>
                <Label htmlFor="wiz_conductor_nombre">Nombre del conductor</Label>
                <Input
                  id="wiz_conductor_nombre"
                  type="text"
                  value={formData.conductor_nombre || ''}
                  onChange={(e) => setFormData({ ...formData, conductor_nombre: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="wiz_conductor_dni">DNI / NIE del conductor</Label>
                <Input
                  id="wiz_conductor_dni"
                  type="text"
                  className="font-mono uppercase"
                  value={formData.conductor_dni || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, conductor_dni: e.target.value.toUpperCase() })
                  }
                />
              </div>
            </div>

            {fleetAlerts.length > 0 && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-1.5 text-xs text-amber-900 dark:text-amber-200">
                <p className="font-bold">Alertas de documentación de flota detectadas:</p>
                {fleetAlerts.map((a, idx) => (
                  <p key={idx}>• {a.message}</p>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PASO 5: PREPARAR DOCUMENTACIÓN */}
        {step === 5 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="wiz_num_di">Número de DI facilitado por el operador (opcional)</Label>
                <Input
                  id="wiz_num_di"
                  type="text"
                  className="font-mono"
                  placeholder="Ej. DCS01410000000120260000001"
                  value={formData.numero_di || ''}
                  onChange={(e) => setFormData({ ...formData, numero_di: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="wiz_obs">Observaciones / reservas para el DeCA</Label>
                <Input
                  id="wiz_obs"
                  type="text"
                  placeholder="Ej. Carga paletizada en muelle 2"
                  value={formData.observaciones_reservas || ''}
                  onChange={(e) => setFormData({ ...formData, observaciones_reservas: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Lista de comprobación documental y responsables
              </h3>
              {evaluation.findings.map((finding) => {
                const style = findingBadge(finding.level);
                return (
                  <div
                    key={finding.id}
                    className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${style.box}`}
                  >
                    {style.icon}
                    <div className="space-y-1 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-bold">{finding.title}</span>
                        <span className="px-2 py-0.5 rounded-full bg-white/70 dark:bg-slate-900/60 text-[10px] font-bold uppercase">
                          {style.label} · Responsable: {finding.responsible}
                        </span>
                      </div>
                      <p className="opacity-90 leading-relaxed">{finding.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PASO 6: REVISAR Y GUARDAR */}
        {step === 6 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-400">Origen y Cliente</span>
                <p className="font-bold text-slate-900 dark:text-white">
                  {formData.cargador_razon_social || 'Pendiente'} ({formData.cargador_nif || '-'})
                </p>
                <p className="text-slate-600 dark:text-slate-300">
                  {formData.origen_direccion}, {formData.origen_municipio} ({formData.origen_provincia})
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-400">Destino</span>
                <p className="font-bold text-slate-900 dark:text-white">
                  {formData.destino_direccion || 'Pendiente'}
                </p>
                <p className="text-slate-600 dark:text-slate-300">
                  {formData.destino_municipio} ({formData.destino_provincia})
                  {formData.destino_nima ? ` · NIMA ${formData.destino_nima}` : ' · NIMA no consignado'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-400">Residuo / Mercancía</span>
                <p className="font-bold text-slate-900 dark:text-white">
                  {formData.naturaleza_mercancia || 'Pendiente'}
                </p>
                <p className="text-slate-600 dark:text-slate-300">
                  {formData.peso_kg ? `${formData.peso_kg} kg` : 'Sin peso'}
                  {formData.codigo_ler ? ` · LER ${formData.codigo_ler}` : ''}
                  {formData.fecha_transporte ? ` · Fecha ${formData.fecha_transporte}` : ''}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-400">Vehículo y Conductor</span>
                <p className="font-bold font-mono text-slate-900 dark:text-white">
                  {formData.matricula_tractora || 'Pendiente'}
                  {formData.matricula_remolque ? ` + ${formData.matricula_remolque}` : ''}
                </p>
                <p className="text-slate-600 dark:text-slate-300">
                  {formData.conductor_nombre || 'Sin conductor asignado'}
                  {formData.conductor_dni ? ` (${formData.conductor_dni})` : ''}
                </p>
              </div>
            </div>

            {!evaluation.canIssueDeca && (
              <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 p-3.5 text-xs text-red-800 dark:text-red-200">
                <strong>No se puede confirmar todavía:</strong> hay {evaluation.counts.bloqueo} bloqueo(s) obligatorio(s). Vuelve al Paso 5 para resolverlos.
              </div>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAsFavorite}
                  onChange={(e) => setSaveAsFavorite(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span>Guardar esta combinación como favorito (para repetir en &lt;30s)</span>
              </label>
              {saveAsFavorite && (
                <Input
                  type="text"
                  placeholder="Nombre del favorito (ej. Recogida semanal Talleres Sur)"
                  value={favoriteName}
                  onChange={(e) => setFavoriteName(e.target.value)}
                />
              )}
            </div>
          </div>
        )}

        {/* Navegación inferior del asistente (>= 44px táctil) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Anterior
          </button>

          {step < 6 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(6, s + 1))}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              Siguiente paso
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || !evaluation.canIssueDeca}
              onClick={handleConfirmAndSave}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Confirmando y emitiendo DeCA...' : 'Confirmar y generar DeCA'}
            </button>
          )}
        </div>
      </div>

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
