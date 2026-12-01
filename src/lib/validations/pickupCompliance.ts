// ==============================================================================
// RESIGEST 360 - MOTOR DE EVALUACIÓN DOCUMENTAL DE NUEVA RECOGIDA (TR-02, TR-06)
// Clasifica requisitos en: bloqueo, advertencia, pendiente_verificar y recomendacion,
// indicando siempre el responsable legal (Transportista, Operador o Gestor).
// ==============================================================================

import type { DecaFormData } from '@/types/deca';
import type { FleetComplianceAlert, OperationalProfile } from '@/types/wasteManagement';

export type ComplianceFindingLevel =
  | 'bloqueo'
  | 'advertencia'
  | 'pendiente_verificar'
  | 'recomendacion';

export type ResponsibleActor =
  | 'Transportista'
  | 'Operador del traslado'
  | 'Gestor de destino';

export interface PickupComplianceFinding {
  id: string;
  level: ComplianceFindingLevel;
  title: string;
  detail: string;
  responsible: ResponsibleActor;
}

export interface PickupComplianceEvaluation {
  canIssueDeca: boolean;
  canEmitDiDirectly: boolean;
  requiresPriorNotification: boolean;
  findings: PickupComplianceFinding[];
  counts: Record<ComplianceFindingLevel, number>;
}

export interface EvaluatePickupInput {
  formData: Partial<DecaFormData>;
  perfilOperativo: OperationalProfile;
  roles?: string[] | null;
  isAdmin?: boolean;
  fleetAlerts?: FleetComplianceAlert[];
  destinationVerifiedInCatalog?: boolean;
  compositionDoubt?: boolean;
}

/**
 * Evalúa de forma determinista el estado documental y de cumplimiento de una recogida
 * sin convertir nunca un dato desconocido en una validación administrativa.
 */
export function evaluatePickupCompliance(
  input: EvaluatePickupInput
): PickupComplianceEvaluation {
  const {
    formData,
    perfilOperativo,
    roles,
    isAdmin = false,
    fleetAlerts = [],
    destinationVerifiedInCatalog = false,
    compositionDoubt = false,
  } = input;

  const findings: PickupComplianceFinding[] = [];
  const safeRoles = Array.isArray(roles) ? roles : [];
  const isCarrierOnly =
    !isAdmin &&
    perfilOperativo === 'transportista' &&
    !safeRoles.includes('productor') &&
    !safeRoles.includes('gestor') &&
    !safeRoles.includes('negociante') &&
    !safeRoles.includes('agente');

  const isHazardous =
    Boolean(formData.es_residuo_peligroso) || Boolean(formData.codigo_ler?.includes('*'));
  const cleanLer = (formData.codigo_ler || '').replace(/\D/g, '');
  const requiresPriorNotification = isHazardous || cleanLer === '200301';

  // 1. Bloqueos obligatorios para emitir DeCA
  if (!formData.cargador_razon_social?.trim() || !formData.cargador_nif?.trim() || !formData.cargador_domicilio?.trim()) {
    findings.push({
      id: 'missing-cargador',
      level: 'bloqueo',
      title: 'Faltan datos obligatorios del cargador contractual',
      detail: 'Completa razón social, NIF/CIF y domicilio del cliente/cargador (Paso 1).',
      responsible: 'Transportista',
    });
  }

  if (!formData.origen_direccion?.trim() || !formData.origen_municipio?.trim() || !formData.origen_provincia?.trim()) {
    findings.push({
      id: 'missing-origin',
      level: 'bloqueo',
      title: 'Faltan datos del punto de carga (origen)',
      detail: 'Indica dirección, municipio y provincia de recogida (Paso 1).',
      responsible: 'Transportista',
    });
  }

  if (!formData.naturaleza_mercancia?.trim() || !formData.peso_kg || Number(formData.peso_kg) <= 0) {
    findings.push({
      id: 'missing-goods',
      level: 'bloqueo',
      title: 'Falta descripción de la mercancía o peso mayor que cero',
      detail: 'Indica qué recoges y la cantidad estimada en kilogramos (Paso 2).',
      responsible: 'Transportista',
    });
  }

  if (!formData.destino_direccion?.trim() || !formData.destino_municipio?.trim() || !formData.destino_provincia?.trim()) {
    findings.push({
      id: 'missing-destination',
      level: 'bloqueo',
      title: 'Faltan datos de la instalación de destino',
      detail: 'Indica dirección, municipio y provincia de entrega (Paso 3).',
      responsible: 'Transportista',
    });
  }

  if (!formData.matricula_tractora?.trim()) {
    findings.push({
      id: 'missing-vehicle',
      level: 'bloqueo',
      title: 'Falta la matrícula del vehículo',
      detail: 'Selecciona un vehículo de tu flota o introduce la matrícula tractora (Paso 4).',
      responsible: 'Transportista',
    });
  }

  // 2. Separación legal Transportista vs Operador del Traslado (RD 553/2020)
  if (isCarrierOnly) {
    findings.push({
      id: 'di-operator-required',
      level: 'advertencia',
      title: 'El Documento de Identificación (DI) debe emitirlo el operador del traslado',
      detail:
        'Tu condición de transportista habilita a emitir el DeCA y registrar la entrega, pero no te convierte en operador del traslado (RD 553/2020). Solicita o vincula el DI emitido por el productor, negociante o gestor legitimado.',
      responsible: 'Operador del traslado',
    });
  }

  // 3. Residuo peligroso / dudas de composición / NT
  if (compositionDoubt) {
    findings.push({
      id: 'composition-doubt',
      level: 'advertencia',
      title: 'Duda de composición o peligrosidad señalada',
      detail:
        'No asignes un código LER sin confirmación. Escala la caracterización al productor u operador antes de iniciar el traslado.',
      responsible: 'Operador del traslado',
    });
  }

  if (requiresPriorNotification) {
    findings.push({
      id: 'nt-required',
      level: 'advertencia',
      title: 'Traslado sujeto a Notificación Previa (NT) y control ADR',
      detail:
        'El residuo declarado requiere Notificación Previa presentada y vigente (art. 3.2 RD 553/2020) y verificar habilitación ADR de vehículo y conductor.',
      responsible: 'Operador del traslado',
    });
  }

  // 4. Alertas reales de flota (ITV, Seguro, ADR, CAP)
  for (const alert of fleetAlerts) {
    findings.push({
      id: `fleet-${alert.entityType}-${alert.entityId ?? 'x'}-${alert.documentType}`,
      level: alert.status === 'caducado' ? 'advertencia' : 'recomendacion',
      title:
        alert.status === 'caducado'
          ? `Documentación de flota caducada (${alert.documentType})`
          : `Vencimiento próximo en flota (${alert.documentType})`,
      detail: alert.message,
      responsible: 'Transportista',
    });
  }

  // 5. Datos pendientes de verificar (TR-06: nunca convertir ausencia en validación)
  if (!formData.transportista_autorizacion?.trim() && !formData.transportista_nima?.trim()) {
    findings.push({
      id: 'carrier-auth-unverified',
      level: 'pendiente_verificar',
      title: 'Autorización de transporte y NIMA pendientes de consignar',
      detail:
        'Tu ficha no incluye todavía número de autorización/inscripción ni NIMA. El PDF DeCA indicará «No consignada (dato pendiente de verificar)» hasta que lo registres en Mi Empresa.',
      responsible: 'Transportista',
    });
  }

  if (!destinationVerifiedInCatalog || !formData.destino_nima?.trim()) {
    findings.push({
      id: 'destination-scope-unverified',
      level: 'pendiente_verificar',
      title: 'Cobertura ambiental del destino pendiente de verificar',
      detail:
        'Los datos del destino han sido aportados manualmente o carecen de NIMA/autorización verificada para este LER y operación.',
      responsible: 'Gestor de destino',
    });
  }

  if (!formData.numero_di?.trim() && formData.codigo_ler?.trim()) {
    findings.push({
      id: 'di-link-recommended',
      level: 'recomendacion',
      title: 'Vincular número de DI cuando el operador lo facilite',
      detail:
        'El DeCA acredita el transporte (Orden FOM/2861/2012), pero el traslado de residuos debe ir acompañado del DI correspondiente (RD 553/2020).',
      responsible: 'Operador del traslado',
    });
  }

  const counts: Record<ComplianceFindingLevel, number> = {
    bloqueo: 0,
    advertencia: 0,
    pendiente_verificar: 0,
    recomendacion: 0,
  };
  for (const f of findings) {
    counts[f.level] += 1;
  }

  return {
    canIssueDeca: counts.bloqueo === 0,
    canEmitDiDirectly: !isCarrierOnly && counts.bloqueo === 0,
    requiresPriorNotification,
    findings,
    counts,
  };
}
