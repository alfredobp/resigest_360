import type { Side, Alignment } from 'driver.js';
import type { CompanyRole } from '@/types/wasteManagement';

export interface OnboardingTourStep {
  id: string;
  route: string;
  element: string;
  popover: {
    title: string;
    description: string;
    side?: Side;
    align?: Alignment;
  };
}

export interface RoleOptionMeta {
  role: CompanyRole;
  label: string;
  description: string;
  isPilot: boolean;
}

export const ONBOARDING_ROLE_OPTIONS: RoleOptionMeta[] = [
  {
    role: 'transportista',
    label: 'Transportista',
    description: 'Gestión de flota, vehículos, control DeCA en tránsito, DIs y envíos e-SIR / SIRA.',
    isPilot: true,
  },
  {
    role: 'productor',
    label: 'Productor de Residuos',
    description: 'Perfil de empresa, contratos, DIs/NT, e-SIR / SIRA y Archivo Cronológico.',
    isPilot: true,
  },
  {
    role: 'negociante',
    label: 'Negociante / Intermediario',
    description: 'Operaciones comerciales, directorio, márgenes, contratos, DIs/NT y e-SIR / SIRA.',
    isPilot: true,
  },
  // TODO: Completar experiencia y pasos específicos de piloto para Gestor, Agente, Cliente y Proveedor.
  {
    role: 'gestor',
    label: 'Gestor de Residuos',
    description: 'Planta de tratamiento, e-SIR / SIRA, memorias anuales y control documental (tour base).',
    isPilot: false,
  },
  {
    role: 'agente',
    label: 'Agente',
    description: 'Intermediación por cuenta de terceros y seguimiento documental (tour base).',
    isPilot: false,
  },
];

const REPLAY_TIP_STEP: OnboardingTourStep = {
  id: 'user-menu-replay',
  route: '/app',
  element: '[data-tour="user-menu-trigger"]',
  popover: {
    title: 'Tu menú y repetición del tour',
    description:
      'Desde aquí puedes acceder a tu perfil, configuración y volver a lanzar este tour guiado siempre que lo necesites.',
    side: 'bottom',
    align: 'end',
  },
};

const SHARED_COMPANY_PROFILE_STEPS: OnboardingTourStep[] = [
  {
    id: 'mi-empresa-perfil',
    route: '/residuos/mi-empresa',
    element: '[data-tour="mi-empresa-tipo"]',
    popover: {
      title: 'Configura el perfil de tu empresa',
      description:
        'Selecciona el tipo de empresa (Productor, Transportista, Negociante, Gestor o Agente) y completa tu CIF, NIMA y número de inscripción para operar legalmente.',
      side: 'bottom',
      align: 'start',
    },
  },
  {
    id: 'mi-empresa-sira',
    route: '/residuos/mi-empresa',
    element: '[data-tour="mi-empresa-sira"]',
    popover: {
      title: 'Conexión telemática e-SIR / SIRA',
      description:
      'Configura la conexión con la plataforma oficial de tu comunidad autónoma (e-SIR del MITECO o SIRA en Andalucía). Activa aquí tus credenciales Web Service (Usuario y Contraseña WS) para enviar Documentos de Identificación (DI) firmados mediante protocolo cifrado E3L.',
      side: 'top',
      align: 'start',
    },
  },
];

const SHARED_DI_NT_STEPS: OnboardingTourStep[] = [
  {
    id: 'di-listado',
    route: '/residuos/documentos-identificacion',
    element: '[data-tour="di-header"]',
    popover: {
      title: 'Documentos de Identificación (DI)',
      description:
        'Consulta tus traslados activos, filtra por estado (En Tránsito, En Báscula, Aceptados o Incidencias) y accede al detalle de cada DI.',
      side: 'bottom',
      align: 'start',
    },
  },
  {
    id: 'di-nuevo-perspectiva',
    route: '/residuos/documentos-identificacion/nuevo',
    element: '[data-tour="di-nuevo-perspectiva"]',
    popover: {
      title: 'Crear un nuevo Documento de Identificación (DI)',
      description:
      'Al entrar en un nuevo Documento de Identificación, elige primero si lo emites como Productor/Poseedor o como Gestor Receptor para autorrellenar los datos de tu empresa.',
      side: 'bottom',
      align: 'start',
    },
  },
  {
    id: 'di-nuevo-datos-nt',
    route: '/residuos/documentos-identificacion/nuevo',
    element: '[data-tour="di-nuevo-datos"]',
    popover: {
      title: 'Datos del Documento y Notificación de Traslado (NT)',
      description:
        'Asigna el número de DI, centro de origen y contrato de tratamiento. Cuando el traslado requiere Notificación Previa de Traslado (NT) según normativa (residuos peligrosos o traslado entre CCAA), aquí queda vinculado al expediente oficial.',
      side: 'top',
      align: 'start',
    },
  },
  {
    id: 'di-nuevo-sira',
    route: '/residuos/documentos-identificacion/nuevo',
    element: '[data-tour="di-nuevo-sira-transportista"]',
    popover: {
      title: 'Campos obligatorios para envío telemático',
      description:
      'Los datos del transportista (NIMA, matrícula y dirección) son validados automáticamente antes de transmitir el DI a e-SIR o SIRA sin rechazos.',
      side: 'top',
      align: 'start',
    },
  },
  {
    id: 'integraciones-sira',
    route: '/residuos/integraciones',
    element: '[data-tour="integraciones-sira"]',
    popover: {
      title: 'Monitorización y reintentos e-SIR / SIRA (E3L)',
      description:
      'En Integraciones y Auditoría puedes revisar la tasa de éxito de tus envíos telemáticos a e-SIR / SIRA, inspeccionar el XML E3L y reintentar envíos si fuera necesario.',
      side: 'bottom',
      align: 'start',
    },
  },
];

const BASE_FALLBACK_STEPS: OnboardingTourStep[] = [
  {
    id: 'dashboard-welcome',
    route: '/app',
    element: '[data-tour="dashboard-header"]',
    popover: {
      title: 'Centro de Control Ejecutivo',
      description:
        'Aquí tienes una visión general de alertas normativas, traslados activos y actividad reciente de tu empresa.',
      side: 'bottom',
      align: 'start',
    },
  },
  {
    id: 'sidebar-nav',
    route: '/app',
    element: '[data-tour="sidebar-nav"]',
    popover: {
      title: 'Menú de navegación',
      description:
        'Accede rápidamente a todos los módulos de ResiGest 360 desde la barra lateral.',
      side: 'right',
      align: 'start',
    },
  },
  ...SHARED_COMPANY_PROFILE_STEPS,
  REPLAY_TIP_STEP,
];

/**
 * Registro centralizado de tours por rol.
 * IMPORTANTE: Cada vez que se añada una nueva feature o módulo en ResiGest 360,
 * se debe actualizar este registro con los pasos correspondientes para los roles afectados.
 */
export const ONBOARDING_TOURS: Record<CompanyRole, OnboardingTourStep[]> = {
  transportista: [
    {
      id: 'transportista-dashboard',
      route: '/app',
      element: '[data-tour="dashboard-header"]',
      popover: {
        title: 'Bienvenido al modo Transportista',
        description:
          'Tu inicio operativo prioriza tus portes del día, actuaciones pendientes y accesos de un toque, dejando las estadísticas en una pestaña secundaria.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'transportista-new-pickup',
      route: '/app',
      element: '[data-tour="carrier-new-pickup"]',
      popover: {
        title: 'Prepara una nueva recogida en 1 toque',
        description:
          'Abre el asistente guiado de 6 pasos para seleccionar cliente, residuo, destino, vehículo y generar tu DeCA con autoguardado y favoritos.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'transportista-sidebar',
      route: '/app',
      element: '[data-tour="sidebar-nav"]',
      popover: {
        title: 'Tus módulos principales',
        description:
          'Accede a Nueva recogida, Vista Conductor, Control DeCA, Consulta de DIs asignados, Mi Flota y Mis Clientes y Destinos.',
        side: 'right',
        align: 'start',
      },
    },
    {
      id: 'transportista-mi-empresa',
      route: '/residuos/mi-empresa',
      element: '[data-tour="mi-empresa-tipo"]',
      popover: {
        title: 'Datos de empresa y habilitación de transporte',
        description:
          'Registra tu CIF, NIMA y número de autorización/inscripción para que aparezcan con referencia verificable en tus PDFs DeCA.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'transportista-flota',
      route: '/residuos/flota',
      element: '[data-tour="flota-header"]',
      popover: {
        title: 'Mi Flota y Conductores',
        description:
          'Da de alta vehículos propios (con recuperación automática de borrador ante recargas), conductores y controla vencimientos de ITV, Seguro, ADR y CAP.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'transportista-asistente-recogida',
      route: '/residuos/nueva-recogida',
      element: '[data-tour="pickup-wizard-header"]',
      popover: {
        title: 'Asistente de Nueva Recogida (6 pasos)',
        description:
          'Prepara recogidas habituales o repite un favorito en segundos. El asistente distingue qué corresponde al transportista y qué debe emitir el operador del traslado (RD 553/2020).',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'transportista-deca',
      route: '/residuos/deca',
      element: '[data-tour="deca-header"]',
      popover: {
        title: 'Control DeCA en tránsito',
        description:
          'Consulta tus hojas de ruta DeCA, códigos QR para inspección en carretera, versionado trazable, repetición de servicios y descarga PDF oficial.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'transportista-di-consulta',
      route: '/residuos/documentos-identificacion',
      element: '[data-tour="di-header"]',
      popover: {
        title: 'Consulta de DIs asignados',
        description:
          'Revisa los Documentos de Identificación emitidos por operadores en los que figuras como transportista, firma la carga y genera el DeCA vinculado.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'transportista-facturacion',
      route: '/residuos/facturacion-transporte',
      element: '[data-tour="carrier-billing-header"]',
      popover: {
        title: 'Facturación y Cobros de Transporte',
        description:
          'Valora tus servicios con tarifas, esperas y peajes, emite facturas individuales o recapitulativas mensuales revisadas, genera enlaces de pago en Modo Prueba sin custodia de fondos y concilia cobros o devoluciones.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'transportista-calendario',
      route: '/residuos/calendario',
      element: '[data-tour="calendario-header"]',
      popover: {
        title: 'Calendario Operativo',
        description:
          'Visualiza tus portes DeCA, traslados DI asignados y vencimientos de ITV, seguros, ADR y CAP.',
        side: 'bottom',
        align: 'start',
      },
    },
    REPLAY_TIP_STEP,
  ],

  productor: [
    {
      id: 'productor-dashboard',
      route: '/app',
      element: '[data-tour="dashboard-header"]',
      popover: {
        title: 'Bienvenido al modo Productor',
        description:
        'Controla tus retiradas de residuos, contratos próximos a vencer y el cumplimiento de la normativa vigente.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'productor-quick-actions',
      route: '/app',
      element: '[data-tour="dashboard-quick-actions"]',
      popover: {
        title: 'Acciones rápidas',
        description:
          'Crea un nuevo traslado (DI) o consulta tu Archivo Cronológico con un solo clic.',
        side: 'bottom',
        align: 'end',
      },
    },
    ...SHARED_COMPANY_PROFILE_STEPS,
    {
      id: 'productor-contratos',
      route: '/residuos/contratos',
      element: '[data-tour="contratos-header"]',
      popover: {
        title: 'Contratos de Tratamiento',
        description:
          'Gestiona tus contratos vigentes con gestores autorizados y solicita firmas digitales.',
        side: 'bottom',
        align: 'start',
      },
    },
    ...SHARED_DI_NT_STEPS,
    {
      id: 'productor-archivo',
      route: '/residuos/archivo-cronologico',
      element: '[data-tour="archivo-header"]',
      popover: {
        title: 'Archivo Cronológico Obligatorio',
        description:
          'Todos tus movimientos quedan registrados automáticamente para auditorías e inspecciones.',
        side: 'bottom',
        align: 'start',
      },
    },
    REPLAY_TIP_STEP,
  ],

  negociante: [
    {
      id: 'negociante-dashboard',
      route: '/app',
      element: '[data-tour="dashboard-header"]',
      popover: {
        title: 'Bienvenido al modo Negociante',
        description:
          'Supervisa en tiempo real tus operaciones de intermediación, márgenes comerciales y alertas documentales.',
        side: 'bottom',
        align: 'start',
      },
    },
    ...SHARED_COMPANY_PROFILE_STEPS,
    {
      id: 'negociante-empresas',
      route: '/residuos/empresas',
      element: '[data-tour="empresas-header"]',
      popover: {
        title: 'Directorio de Empresas y Contactos',
        description:
          'Centraliza productores, gestores finales y clientes con los que operas habitualmente.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'negociante-operaciones',
      route: '/residuos/operaciones',
      element: '[data-tour="operaciones-header"]',
      popover: {
        title: 'Operaciones Comerciales',
        description:
          'Registra compras, ventas, costes logísticos y controla la rentabilidad por tonelada.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      id: 'negociante-contratos',
      route: '/residuos/contratos',
      element: '[data-tour="contratos-header"]',
      popover: {
        title: 'Contratos y Trazabilidad',
        description:
          'Asegura que cada operación cuenta con contrato de tratamiento antes de emitir los traslados.',
        side: 'bottom',
        align: 'start',
      },
    },
    ...SHARED_DI_NT_STEPS,
    {
      id: 'transportista-calendario',
      route: '/residuos/calendario',
      element: '[data-tour="calendario-header"]',
      popover: {
        title: 'Calendario Operativo',
        description:
          'Visualiza en formato calendario tus traslados DI, NTs, portes DeCA, caducidades de contratos, ITV, seguros y ADR/CAP.',
        side: 'bottom',
        align: 'start',
      },
    },
    REPLAY_TIP_STEP,
  ],

  // TODO: Definir pasos específicos para 'gestor' tras el piloto (SIRA, Memorias Anuales, Recepción en Planta).
  gestor: BASE_FALLBACK_STEPS,
  // TODO: Definir pasos específicos para 'agente' tras el piloto.
  agente: BASE_FALLBACK_STEPS,
  // TODO: Definir pasos específicos para 'cliente' tras el piloto.
  cliente: BASE_FALLBACK_STEPS,
  // TODO: Definir pasos específicos para 'proveedor' tras el piloto.
  proveedor: BASE_FALLBACK_STEPS,
};

export function getTourStepsForRole(role?: CompanyRole | null): OnboardingTourStep[] {
  if (!role || !ONBOARDING_TOURS[role]) {
    return BASE_FALLBACK_STEPS;
  }
  return ONBOARDING_TOURS[role];
}
