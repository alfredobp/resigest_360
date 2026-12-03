// =====================================================
// WASTE MANAGEMENT TYPES
// Tipos TypeScript para el sistema de gestión de residuos
// =====================================================

// =====================================================
// TREATMENT MANAGER (Gestor de Tratamiento)
// =====================================================

export interface TreatmentManager {
  id: number;
  user_id: string;

  // Datos básicos
  nombre: string;
  razon_social: string;
  cif: string;
  nima?: string;
  numero_autorizacion?: string;

  // Domicilio
  direccion?: string;
  codigo_postal?: string;
  municipio?: string;
  provincia?: string;

  // Contacto
  telefono?: string;
  email?: string;
  persona_contacto?: string;

  // Metadata
  notas?: string;
  activo: boolean;
  created_at: string;
  updated_at: string;

  // Integración Holded
  holded_contact_id?: string;

  // Origen en el directorio unificado (evita colisión FK en waste_contracts)
  source?: 'carriers' | 'treatment_managers' | 'companies';
  company_id?: number;
}

export interface TreatmentManagerFormData {
  nombre: string;
  razon_social: string;
  cif: string;
  nima?: string;
  numero_autorizacion?: string;
  direccion?: string;
  codigo_postal?: string;
  municipio?: string;
  provincia?: string;
  telefono?: string;
  email?: string;
  persona_contacto?: string;
  notas?: string;
  pin_acceso?: string;
  pwa_habilitado?: boolean;
  activo?: boolean;
  holded_contact_id?: string;
}

export type ExpiryStatus = 'vigente' | 'proximo' | 'caducado' | 'no_aplica';

export interface FleetComplianceAlert {
  entityType: 'driver' | 'vehicle';
  entityId?: number;
  entityLabel: string;
  documentType: 'ITV' | 'Seguro' | 'ADR' | 'CAP';
  status: 'proximo' | 'caducado';
  expiryDate: string;
  daysRemaining: number;
  message: string;
}

export interface FleetVehicle {
  id: string;
  matricula: string;
  tipo?: string; // 'Tractora', 'Rígido', 'Remolque', 'Portacontenedores', 'Furgón', 'Cisterna', 'Pulpo'
  remolque?: string;
  marca_modelo?: string;
  mma_kg?: number;
  tara_kg?: number;
  fecha_caducidad_itv?: string;
  fecha_caducidad_seguro?: string;
  tiene_adr?: boolean;
  fecha_caducidad_adr?: string;
  tarjeta_transporte?: string;
  autorizacion_especial?: string;
  notas?: string;
  pin_acceso?: string;
  pwa_habilitado?: boolean;
  activo?: boolean;
  idempotency_key?: string;
}

export interface FleetDriver {
  id: string;
  nombre: string;
  dni?: string;
  telefono?: string;
  email?: string;
  vehiculo_asignado?: string; // matrícula
  remolque_asignado?: string;
  carnet_tipo?: string;
  tiene_adr?: boolean;
  fecha_caducidad_adr?: string;
  fecha_caducidad_cap?: string;
  notas?: string;
  pin_acceso?: string;
  pwa_habilitado?: boolean;
  activo?: boolean;
  idempotency_key?: string;
}

export interface CarrierVehicle {
  id: number;
  user_id: string;
  company_id?: number | null;
  carrier_id?: number | null;
  matricula: string;
  tipo: string;
  remolque_habitual?: string | null;
  marca_modelo?: string | null;
  mma_kg?: number | null;
  tara_kg?: number | null;
  fecha_caducidad_itv?: string | null;
  fecha_caducidad_seguro?: string | null;
  tiene_adr: boolean;
  fecha_caducidad_adr?: string | null;
  tarjeta_transporte?: string | null;
  autorizacion_especial?: string | null;
  notas?: string | null;
  pin_acceso?: string | null;
  pwa_habilitado?: boolean;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface CarrierVehicleFormData {
  company_id?: number | null;
  carrier_id?: number | null;
  matricula: string;
  tipo?: string;
  remolque_habitual?: string;
  marca_modelo?: string;
  mma_kg?: number | null;
  tara_kg?: number | null;
  fecha_caducidad_itv?: string;
  fecha_caducidad_seguro?: string;
  tiene_adr?: boolean;
  fecha_caducidad_adr?: string;
  tarjeta_transporte?: string;
  autorizacion_especial?: string;
  notas?: string;
  pin_acceso?: string;
  pwa_habilitado?: boolean;
  activo?: boolean;
  idempotency_key?: string;
}

export interface CarrierDriver {
  id: number;
  user_id: string;
  company_id?: number | null;
  carrier_id?: number | null;
  vehicle_id?: number | null;
  nombre: string;
  dni?: string | null;
  telefono?: string | null;
  email?: string | null;
  vehiculo_asignado?: string | null;
  remolque_asignado?: string | null;
  carnet_tipo?: string | null;
  tiene_adr: boolean;
  fecha_caducidad_adr?: string | null;
  fecha_caducidad_cap?: string | null;
  notas?: string | null;
  pin_acceso?: string | null;
  pwa_habilitado?: boolean;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface CarrierDriverFormData {
  company_id?: number | null;
  carrier_id?: number | null;
  vehicle_id?: number | null;
  nombre: string;
  dni?: string;
  telefono?: string;
  email?: string;
  vehiculo_asignado?: string;
  remolque_asignado?: string;
  carnet_tipo?: string;
  tiene_adr?: boolean;
  fecha_caducidad_adr?: string;
  fecha_caducidad_cap?: string;
  notas?: string;
  pin_acceso?: string;
  pwa_habilitado?: boolean;
  activo?: boolean;
  idempotency_key?: string;
}

export interface Carrier {
  id: number;
  user_id: string;

  // Datos básicos
  razon_social: string;
  cif: string;
  nima?: string;
  numero_autorizacion?: string;

  // Vehículo
  matricula?: string;

  // Flota de medios y conductores (UXDEV-08)
  flota_vehiculos?: FleetVehicle[];
  flota_conductores?: FleetDriver[];

  // Domicilio
  direccion?: string;
  codigo_postal?: string;
  municipio?: string;
  provincia?: string;

  // Contacto
  telefono?: string;
  email?: string;
  persona_contacto?: string;

  // Metadata
  notas?: string;
  activo: boolean;
  created_at: string;
  updated_at: string;

  // Integración Holded
  holded_contact_id?: string;

  // Origen en el directorio unificado (evita colisión FK en waste_contracts)
  source?: 'carriers' | 'treatment_managers' | 'companies';
  company_id?: number;
}

export interface CarrierFormData {
  razon_social: string;
  cif: string;
  nima?: string;
  numero_autorizacion?: string;
  matricula?: string;
  flota_vehiculos?: FleetVehicle[];
  flota_conductores?: FleetDriver[];
  direccion?: string;
  codigo_postal?: string;
  municipio?: string;
  provincia?: string;
  telefono?: string;
  email?: string;
  persona_contacto?: string;
  notas?: string;
  pin_acceso?: string;
  pwa_habilitado?: boolean;
  activo?: boolean;
  holded_contact_id?: string;
}

// =====================================================
// COMPANY (Empresa) 
// =====================================================

export type CompanyRole = 'productor' | 'gestor' | 'transportista' | 'negociante' | 'agente' | 'cliente' | 'proveedor';
export type FacilityType = 'produccion' | 'tratamiento' | 'almacen' | 'sede_logistica';

export type OperationalProfile =
  | 'productor'
  | 'chatarreria'
  | 'gestor_rp'
  | 'baterias'
  | 'transportista'
  | 'negociante'
  | 'completo';

export type AppModule =
  | 'empresas'
  | 'contratos'
  | 'gestores'
  | 'flota_transporte'
  | 'di'
  | 'deca'
  | 'archivo_cronologico'
  | 'operaciones_comerciales'
  | 'memorias_anuales'
  | 'sira_integraciones'
  | 'transporte_pwa_evidencias'
  | 'facturacion_transporte';

export type MembershipRole = 'owner' | 'consultor_admin' | 'consultor_operador' | 'lectura';

export interface CompanyMembership {
  id: number;
  company_id: number;
  user_id: string;
  role: MembershipRole;
  can_view_commercial: boolean;
  expires_at?: string | null;
  granted_by?: string | null;
  delegation_reason?: string | null;
  terms_accepted_at?: string | null;
  terms_version?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface CompanyDelegationRecord extends CompanyMembership {
  delegate_email: string;
  delegate_name: string;
}

export interface GrantDelegationInput {
  companyId: number;
  role: Exclude<MembershipRole, 'owner'>;
  canViewCommercial: boolean;
  expiresAt: string;
  termsAccepted?: boolean;
  termsVersion?: string;
  reason?: string;
  delegateEmail?: string;
}

export interface AdminDelegationSummary {
  company_id: number;
  role: MembershipRole;
  can_view_commercial: boolean;
  expires_at?: string | null;
  delegation_reason?: string | null;
  terms_accepted_at?: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Company {
  id: number;
  user_id: string;

  // Datos básicos
  razon_social: string;
  nombre_comercial?: string;
  cif: string;

  // Números de registro y RD 764/2026
  nima?: string;
  numero_inscripcion?: string;
  tipo_inscripcion?: OfficialRegistrationCode | string;
  estado_verificacion_nima?: NimaVerificationStatus;
  fecha_ultima_verificacion_nima?: string;
  cnae?: string;
  numero_autorizacion?: string;
  matricula?: string;

  // Domicilio social
  domicilio_social?: string;
  codigo_postal_social?: string;
  municipio_social?: string;
  provincia_social?: string;

  // Domicilio instalación
  domicilio_instalacion?: string;
  codigo_postal_instalacion?: string;
  municipio_instalacion?: string;
  provincia_instalacion?: string;

  // Contacto
  telefono?: string;
  email?: string;
  persona_contacto?: string;

  // Clasificación y Roles Múltiples
  tipo_empresa: 'productor' | 'gestor' | 'transportista' | 'negociante' | 'agente';
  roles?: CompanyRole[];
  is_my_company?: boolean;
  perfil_operativo?: OperationalProfile;
  modulos_activos?: AppModule[];
  onboarding_completado?: boolean;

  // Logo
  logo_url?: string;

  // Metadata
  notas?: string;
  activo: boolean;
  created_at: string;
  updated_at: string;

  // Integración SIRA
  sira_usuario?: string;
  sira_password?: string;
  sira_activo?: boolean;

  // Integración Holded
  holded_api_key?: string;

  // Pasarela Stripe Connect sin custodia (Fase 2C - Modo Prueba acct_...)
  stripe_account_id?: string | null;

  // Firma electrónica con Certificado Digital (AutoFirma / PAdES)
  firma_electronica_activa?: boolean;

  // Preferencias de interfaz (false = modo simplificado por defecto)
  mostrar_ayudas_ui?: boolean;

  // Configuraciones modulares de la app por perfil/empresa
  app_config?: CompanyAppConfig;

  // Planes Premium multi-rol y período de cortesía
  plan_tier?: 'basico' | 'trial' | 'premium';
  premium_features?: string[];
  trial_ends_at?: string | null;
  premium_expires_at?: string | null;

  // Relaciones
  production_centers?: ProductionCenter[];
}

export interface DecaMobileConfig {
  permitir_firma_movil: boolean;
  permitir_subida_ticket: boolean;
  permitir_finalizar_movil: boolean;
  requerir_dni_conductor: boolean;
  notificar_push_conductor?: boolean;
}

export interface CompanyAppConfig {
  deca?: DecaMobileConfig;
}

export interface ProductionCenter {
  id: number;
  company_id: number;
  user_id: string;

  nombre: string;
  direccion: string;
  nima: string;
  municipio?: string;
  provincia?: string;
  codigo_postal?: string;
  descripcion?: string;
  tipo_instalacion?: FacilityType;
  cnae?: string;
  tipo_inscripcion?: OfficialRegistrationCode | string;
  numero_inscripcion?: string;
  organismo_registro?: string;
  estado_verificacion_nima?: NimaVerificationStatus;
  fecha_ultima_verificacion_nima?: string;
  inscripciones_registro?: CenterRegistration[];
  historial_titularidad?: OwnershipTransferRecord[];

  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductionCenterFormData {
  company_id?: number;
  nombre: string;
  direccion: string;
  nima: string;
  municipio?: string;
  provincia?: string;
  codigo_postal?: string;
  descripcion?: string;
  tipo_instalacion?: FacilityType;
  cnae?: string;
  tipo_inscripcion?: OfficialRegistrationCode | string;
  numero_inscripcion?: string;
  organismo_registro?: string;
  estado_verificacion_nima?: NimaVerificationStatus;
  fecha_ultima_verificacion_nima?: string;
  inscripciones_registro?: CenterRegistration[];
  historial_titularidad?: OwnershipTransferRecord[];
  activo?: boolean;
}

export interface CompanyFormData {
  razon_social: string;
  nombre_comercial?: string;
  cif: string;
  nima?: string;
  numero_inscripcion?: string;
  tipo_inscripcion?: OfficialRegistrationCode | string;
  estado_verificacion_nima?: NimaVerificationStatus;
  fecha_ultima_verificacion_nima?: string;
  cnae?: string;
  numero_autorizacion?: string;
  matricula?: string;
  domicilio_social?: string;
  codigo_postal_social?: string;
  municipio_social?: string;
  provincia_social?: string;
  domicilio_instalacion?: string;
  codigo_postal_instalacion?: string;
  municipio_instalacion?: string;
  provincia_instalacion?: string;
  telefono?: string;
  email?: string;
  persona_contacto?: string;
  tipo_empresa?: 'productor' | 'gestor' | 'transportista' | 'negociante' | 'agente';
  roles?: CompanyRole[];
  is_my_company?: boolean;
  perfil_operativo?: OperationalProfile;
  modulos_activos?: AppModule[];
  onboarding_completado?: boolean;
  logo_url?: string;
  notas?: string;
  pin_acceso?: string;
  pwa_habilitado?: boolean;
  activo?: boolean;

  // Integración SIRA
  sira_usuario?: string;
  sira_password?: string;
  sira_activo?: boolean;

  // Integración Holded
  holded_api_key?: string;

  // Pasarela Stripe Connect sin custodia (Fase 2C - Modo Prueba acct_...)
  stripe_account_id?: string | null;

  // Firma electrónica con Certificado Digital (AutoFirma / PAdES)
  firma_electronica_activa?: boolean;

  // Preferencias de interfaz (false = modo simplificado por defecto)
  mostrar_ayudas_ui?: boolean;

  // Configuraciones modulares de la app por perfil/empresa
  app_config?: CompanyAppConfig;

  // Planes Premium multi-rol y período de cortesía
  plan_tier?: 'basico' | 'trial' | 'premium';
  premium_features?: string[];
  trial_ends_at?: string | null;
  premium_expires_at?: string | null;
}

// =====================================================
// WASTE TYPE (Tipo de Residuo)
// =====================================================

export interface WasteType {
  id: number;
  codigo_ler: string;
  descripcion: string;
  categoria: 'no-peligroso' | 'peligroso';
  estado: 'solido' | 'liquido' | 'pastoso' | 'gaseoso';
  operaciones_permitidas: string[];
  activo: boolean;
  peligroso?: boolean;
  capitulo_codigo?: string;
  capitulo_titulo?: string;
  subcapitulo_codigo?: string;
  subcapitulo_titulo?: string;
  notas?: string;
  created_at?: string;
  updated_at?: string;
}

// =====================================================
// WASTE CONTRACT (Contrato de Tratamiento)
// =====================================================

export interface ContractWasteCode {
  id: number;
  contract_id: number;
  codigo_ler: string;
  descripcion_ler?: string;
  operacion_tratamiento: string; // Ej: 'R03', 'R13', 'D10'
  tarifa_gestion?: number;
  tipo_precio?: string;
  cantidad_estimada_anual?: number;
  created_at: string;
}

export interface ContractWasteCodeFormData {
  codigo_ler: string;
  descripcion_ler?: string;
  operacion_tratamiento: string;
  tarifa_gestion?: number;
  tipo_precio?: string;
  cantidad_estimada_anual?: number;
}

export interface WasteContract {
  id: number;
  user_id: string;

  // Referencias a empresas e instalaciones
  company_id: number;
  gestor_company_id?: number;
  treatment_manager_id?: number;
  producer_center_id?: number | null;
  gestor_center_id?: number | null;
  environmental_authorization_id?: number | null;

  // Datos del contrato
  numero_contrato?: string;
  fecha_contrato: string;
  fecha_inicio?: string;
  fecha_fin?: string;

  // Tipo
  tipo_contrato: 'tratamiento' | 'recogida' | 'transporte' | 'valoracion' | 'eliminacion';

  // Residuos y Operaciones
  codigos_ler?: string[];
  waste_type_ids?: number[];
  descripcion_residuos?: string;
  operaciones_tratamiento?: string[];

  // Condiciones
  cantidad_maxima_anual?: number;
  unidad_cantidad?: string;
  frecuencia_recogida?: string;
  precio_unitario?: number;
  moneda?: string;
  condiciones_entrega?: string;

  // Estado
  estado: 'borrador' | 'pendiente_firma' | 'vigente' | 'finalizado' | 'cancelado';

  // Documentación y Firmas
  documento_url?: string;
  firma_productor_url?: string;
  firmado_productor?: boolean;
  fecha_firma_productor?: string;
  firma_gestor_url?: string;
  firmado_gestor?: boolean;
  fecha_firma_gestor?: string;

  // Metadata y Versionado de Conformidades (A04-02)
  version?: number;
  signing_token?: string;
  metadata_snapshot?: ContractMetadataSnapshot | null;
  revision_history?: WasteContractRevision[];
  notas?: string;
  created_at: string;
  updated_at: string;

  // Relaciones (populated)
  company?: Company;
  gestor_company?: Company;
  treatment_manager?: TreatmentManager;
  producer_center?: ProductionCenter;
  gestor_center?: ProductionCenter;
  environmental_authorization?: EnvironmentalAuthorization;
  waste_types?: WasteType[];
  contract_waste_codes?: ContractWasteCode[];
}

export interface ContractSignerAttribution {
  nombre?: string;
  dni?: string;
  representacion?: string;
  modo_captura?: 'sesion_propia' | 'presencial_asistida' | 'enlace_publico';
  capturado_por?: string;
  fecha?: string;
}

export interface ContractMetadataSnapshot {
  version?: number;
  snapshot_date?: string;
  pdf_hash?: string;
  company?: Partial<Company>;
  gestor_company?: Partial<Company>;
  producer_center?: Partial<ProductionCenter>;
  gestor_center?: Partial<ProductionCenter>;
  environmental_authorization?: Partial<EnvironmentalAuthorization>;
  firmantes?: {
    productor?: ContractSignerAttribution;
    gestor?: ContractSignerAttribution;
  };
}

export interface WasteContractRevision {
  version: number;
  archived_at: string;
  motivo_cambio?: string;
  changed_fields: string[];
  cantidad_maxima_anual?: number;
  unidad_cantidad?: string;
  frecuencia_recogida?: string;
  precio_unitario?: number;
  moneda?: string;
  fecha_inicio?: string;
  fecha_fin?: string;
  codigos_ler?: string[];
  operaciones_tratamiento?: string[];
  contract_waste_codes?: ContractWasteCode[];
  firmado_productor?: boolean;
  firma_productor_url?: string;
  fecha_firma_productor?: string;
  firmado_gestor?: boolean;
  firma_gestor_url?: string;
  fecha_firma_gestor?: string;
  documento_url?: string;
  metadata_snapshot?: ContractMetadataSnapshot | null;
}

export interface WasteContractFormData {
  company_id: number;
  gestor_company_id?: number;
  treatment_manager_id?: number;
  producer_center_id?: number | null;
  gestor_center_id?: number | null;
  environmental_authorization_id?: number | null;
  numero_contrato?: string;
  fecha_contrato: string;
  fecha_inicio?: string;
  fecha_fin?: string;
  tipo_contrato: 'tratamiento' | 'recogida' | 'transporte' | 'valoracion' | 'eliminacion';
  codigos_ler?: string[];
  waste_type_ids?: number[];
  descripcion_residuos?: string;
  operaciones_tratamiento?: string[];
  cantidad_maxima_anual?: number;
  unidad_cantidad?: string;
  frecuencia_recogida?: string;
  precio_unitario?: number;
  moneda?: string;
  condiciones_entrega?: string;
  estado?: 'borrador' | 'pendiente_firma' | 'vigente' | 'finalizado' | 'cancelado';
  documento_url?: string;
  firma_productor_url?: string;
  fecha_firma_productor?: string;
  firma_gestor_url?: string;
  fecha_firma_gestor?: string;
  notas?: string;
  version?: number;
  metadata_snapshot?: ContractMetadataSnapshot | null;
  contract_waste_codes?: ContractWasteCodeFormData[];
}

// =====================================================
// IDENTIFICATION DOCUMENT (Documento de Identificación)
// =====================================================

export interface IdentificationDocument {
  id: number;
  user_id: string;
  contract_id?: number;
  company_id: number;
  production_center_id?: number;
  transportista_company_id?: number | null;
  gestor_company_id?: number | null;

  numero_documento: string;
  fecha_documento: string;
  tipo_notificacion: 'sin-notificacion' | 'con-notificacion-previa';
  numero_notificacion?: string;
  prior_notification_id?: number;

  // Operador del Traslado (Art. 2.a RD 553/2020)
  operador_tipo?: 'productor' | 'gestor' | 'negociante' | 'agente' | 'poseedor';
  operador_razon_social?: string;
  operador_cif?: string;
  operador_nima?: string;
  operador_direccion?: string;
  operador_codigo_postal?: string;
  operador_municipio?: string;
  operador_provincia?: string;
  operador_telefono?: string;
  operador_email?: string;

  // Productor
  productor_razon_social: string;
  productor_cif: string;
  productor_nima?: string;
  productor_direccion?: string;
  productor_codigo_postal?: string;
  productor_municipio?: string;
  productor_provincia?: string;
  productor_telefono?: string;

  // Gestor
  gestor_razon_social: string;
  gestor_cif: string;
  gestor_nima?: string;
  gestor_numero_autorizacion?: string;
  gestor_direccion?: string;
  gestor_codigo_postal?: string;
  gestor_municipio?: string;
  gestor_provincia?: string;
  gestor_telefono?: string;

  // Transportista
  transportista_razon_social?: string;
  transportista_cif?: string;
  transportista_nima?: string;
  transportista_matricula?: string;
  transportista_direccion?: string;
  transportista_codigo_postal?: string;
  transportista_municipio?: string;
  transportista_provincia?: string;
  transportista_telefono?: string;

  // Residuo
  waste_type_id?: number;
  codigo_ler: string;
  descripcion_residuo: string;
  estado_fisico: 'solido' | 'liquido' | 'pastoso' | 'gaseoso';
  peligrosidad: 'no-peligroso' | 'peligroso';

  // Cantidad y Contenedores
  cantidad: number;
  unidad: 'kg' | 'toneladas' | 'litros' | 'm3' | 'unidades';
  densidad_justificada_kg_m3?: number;
  numero_envases?: number;
  tipo_envases?: string;
  contenedor_detalles?: ContainerSpecification[];
  fecha_inicio_deposito?: string;

  // Tratamiento
  operacion_tratamiento?: string; // Operación prevista declarada al emitir el DI
  operacion_tratamiento_ejecutada?: string; // Operación realmente ejecutada al cierre
  descripcion_tratamiento?: string;

  // Acreditación contractual alternativa (cuando el contrato no está en la plataforma)
  contrato_externo_referencia?: string;
  contrato_externo_evidencia_url?: string;
  supuesto_excepcion_contrato?: string;

  // Fechas
  fecha_recogida?: string;
  fecha_entrega?: string;

  // Ciclo de Vida y Trazabilidad del Traslado (RD 553/2020)
  estado_traslado?: EstadoTraslado;
  peso_origen_kg?: number;
  peso_destino_kg?: number;
  diferencia_peso_kg?: number;
  porcentaje_discrepancia?: number;
  numero_albaran_gestor?: string;
  ticket_pesada_url?: string;
  justificante_recepcion_url?: string;
  fecha_salida?: string;
  fecha_llegada_destino?: string;
  fecha_tratamiento?: string;
  resultado_recepcion?: ResultadoRecepcion;
  tipo_incidencia?: TipoIncidencia | string;
  motivo_incidencia?: string;
  cantidad_rechazada_kg?: number;

  // Justificación de discrepancia de báscula (RD 553/2020)
  causa_discrepancia?: CausaDiscrepancia | null;
  justificacion_discrepancia?: string | null;
  justificacion_discrepancia_at?: string | null;
  justificacion_discrepancia_by?: string | null;
  justificacion_discrepancia_by_nombre?: string | null;

  // Firmas y Datos de Intervinientes
  firmado_productor: boolean;
  firmado_gestor: boolean;
  firmado_transportista: boolean;
  fecha_firma_productor?: string;
  fecha_firma_gestor?: string;
  fecha_firma_transportista?: string;
  firma_productor_url?: string;
  nombre_productor?: string;
  dni_productor?: string;
  firma_gestor_url?: string;
  nombre_gestor?: string;
  dni_gestor?: string;
  firma_transportista_url?: string;
  nombre_transportista?: string;
  dni_transportista?: string;

  // Documentación y Firma Pública
  documento_url?: string;
  signing_token?: string;
  signing_token_expires_at?: string;

  // Estado administrativo general
  estado: 'borrador' | 'pendiente-firma' | 'completado' | 'cancelado';

  // Metadata
  notas?: string;
  created_at: string;
  updated_at: string;

  // Relaciones
  company?: Company;
  production_center?: ProductionCenter;
  contract?: WasteContract;
  waste_type?: WasteType;
}

export type EstadoTraslado =
  | 'borrador'
  | 'en_transito'
  | 'recepcionado'
  | 'aceptado'
  | 'rechazado_parcial'
  | 'rechazado_total'
  | 'tratado';

export type ResultadoRecepcion = 'aceptado' | 'rechazado_parcial' | 'rechazado_total';

export type TipoIncidencia =
  | 'discrepancia_peso'
  | 'residuo_no_conforme'
  | 'etiquetado_incorrecto'
  | 'envase_deteriorado'
  | 'otro';

export interface RecordDeparturePayload {
  fecha_salida: string;
  transportista_razon_social?: string;
  transportista_cif?: string;
  transportista_nima?: string;
  transportista_matricula?: string;
  nombre_transportista?: string;
  dni_transportista?: string;
  firma_transportista_url?: string;
  signatureBase64?: string;
  peso_origen_kg?: number;
  contract_id?: number;
  contrato_externo_referencia?: string;
  contrato_externo_evidencia_url?: string;
  supuesto_excepcion_contrato?: string;
}

export interface RecordReceptionPayload {
  fecha_llegada_destino: string;
  peso_destino_kg: number;
  numero_albaran_gestor?: string;
  ticket_pesada_url?: string;
  resultado_recepcion: ResultadoRecepcion;
  /** Justificación opcional si el peso en destino supera los umbrales de tolerancia */
  causa_discrepancia?: CausaDiscrepancia;
  justificacion_discrepancia?: string;
  tipo_incidencia?: TipoIncidencia | string;
  motivo_incidencia?: string;
  cantidad_rechazada_kg?: number;
  nombre_gestor?: string;
  dni_gestor?: string;
  firma_gestor_url?: string;
  signatureBase64?: string;
}

export interface RecordExternalReceptionPayload {
  peso_destino_kg: number;
  fecha_llegada_destino?: string;
  numero_albaran_gestor?: string;
  ticket_pesada_url?: string;
  justificante_recepcion_url?: string;
  observaciones?: string;
  causa_discrepancia?: CausaDiscrepancia;
  justificacion_discrepancia?: string;
}

export type CausaDiscrepancia =
  | 'merma_humedad'
  | 'evaporacion'
  | 'tara_bascula'
  | 'estimacion_origen'
  | 'otro';

export interface JustifyDiscrepancyPayload {
  causa: CausaDiscrepancia;
  texto: string;
}

export interface RecordIncidentPayload {
  tipo_incidencia: TipoIncidencia | string;
  motivo_incidencia: string;
  resultado_recepcion: 'rechazado_parcial' | 'rechazado_total';
  cantidad_rechazada_kg?: number;
}

export interface CompleteTreatmentPayload {
  operacion_tratamiento: string;
  fecha_tratamiento?: string;
  descripcion_tratamiento?: string;
  notas?: string;
}

// =====================================================
// ANNUAL REPORT (Memoria Anual)
// =====================================================

export interface AnnualReport {
  id: number;
  user_id: string;
  company_id: number;
  production_center_id?: number;

  anio: number;
  tipo_memoria: 'productor' | 'gestor' | 'negociante' | 'agente' | 'transportista';

  fecha_inicio: string;
  fecha_fin: string;

  estado: 'borrador' | 'generado' | 'presentado' | 'validado';

  total_residuos_generados?: number;
  total_residuos_gestionados?: number;
  unidad?: string;

  documento_excel_url?: string;
  documento_pdf_url?: string;

  fecha_presentacion?: string;
  numero_registro_sira?: string;
  sira_presentado: boolean;

  notas?: string;
  created_at: string;
  updated_at: string;

  // Relaciones
  company?: Company;
  production_center?: ProductionCenter;
  lines?: AnnualReportLine[];
}

export interface AnnualReportLine {
  id: number;
  annual_report_id: number;

  identification_document_ids?: number[];

  codigo_ler: string;
  descripcion_residuo: string;

  origen_razon_social?: string;
  origen_nima?: string;
  destino_razon_social?: string;
  destino_nima?: string;

  cantidad_total: number;
  unidad: string;
  numero_operaciones?: number;

  operacion_tratamiento?: string;

  created_at: string;
  updated_at: string;
}

// =====================================================
// MEMORIA ANUAL (Annual Memory/Report)
// =====================================================

export type TipoMemoria =
  | 'productor'           // Memoria Anual de Productores
  | 'gestor'              // Memoria Anual de Gestores
  | 'gestor_raee'         // Memoria Anual de Gestores RAEE
  | 'negociante'          // Memoria Anual de Negociantes
  | 'transportista'       // Memoria Anual de Transportistas
  | 'agente';             // Memoria Anual de Agentes

export type EstadoMemoria =
  | 'borrador'            // En proceso de generación/revisión
  | 'revision'            // Pendiente de revisión
  | 'completada'          // Completada y revisada
  | 'presentada'          // Presentada ante la autoridad
  | 'archivada';          // Archivada

export interface MemoriaAnual {
  id: number;
  user_id: string;
  company_id: number;
  production_center_id?: number;

  // Datos básicos
  tipo_memoria: TipoMemoria;
  año: number;
  numero_memoria: string;        // MA-2024-PROD-001

  // Datos de la empresa en el momento de la memoria
  nombre_empresa: string;
  nif_empresa: string;
  nombre_centro?: string;
  municipio_centro?: string;
  nima?: string;

  // Datos calculados desde los DI
  total_movimientos: number;      // Total de movimientos registrados
  total_toneladas: number;        // Total de toneladas gestionadas
  fecha_inicio: string;           // 01/01/año
  fecha_fin: string;              // 31/12/año

  // Resumen por código LER
  resumen_ler?: ResumenLER[];

  // Documentos de identificación incluidos
  documentos_identificacion_ids: number[];

  // Estado y control
  estado: EstadoMemoria;
  fecha_presentacion?: string;
  observaciones?: string;

  // Archivos
  archivo_excel_url?: string;      // URL del Excel generado
  archivo_pdf_url?: string;        // URL del PDF si se genera

  // Metadata
  created_at: string;
  updated_at: string;

  // Relaciones
  production_center?: ProductionCenter;
}

export interface ResumenLER {
  codigo_ler: string;
  descripcion: string;
  cantidad_total: number;
  numero_movimientos: number;
}

// =====================================================
// ENTRADA MEMORIA - Para diferentes tipos de memoria
// =====================================================

// Memoria Anual de Productores
export interface EntradaMemoriaProductor {
  denominacion_proceso: string;
  codigo_ler: string;
  descripcion_residuo: string;
  cantidad_toneladas: number;

  // Destino del residuo
  nima_destino?: string;
  nif_destino: string;
  razon_social_destino: string;
  nombre_centro_destino: string;
  tipo_inscripcion_destino?: string;
  codigo_operacion_rd: string;
  codigo_operacion_rd_4cifras?: string;
  provincia_destino?: string;
  codigo_provincia_destino?: string;
  municipio_destino?: string;
  pais_destino: string;
  codigo_pais_destino: string;
  codigo_di?: string;
}

// Memoria Anual de Gestores - ENTRADAS
export interface EntradaMemoriaGestorEntrada {
  codigo_operacion_rd: string;
  codigo_operacion_rd_4cifras?: string;
  codigo_proceso_interno?: string;
  denominacion_proceso_interno?: string;

  // Identificación del residuo recepcionado
  codigo_ler: string;
  descripcion_residuo: string;
  cantidad_toneladas: number;

  // Instalación de origen
  nima_origen?: string;
  nif_origen: string;
  razon_social_origen: string;
  nombre_centro_origen: string;
  tipo_inscripcion_origen?: string;
  provincia_origen?: string;
  codigo_provincia_origen?: string;
  municipio_origen?: string;
  pais_origen: string;
  codigo_pais_origen: string;
  codigo_di?: string;

  // Organización de la gestión
  srap?: boolean;
  nif_srap?: string;
  nombre_srap?: string;
  nima_srap?: string;
}

// Memoria Anual de Gestores - SALIDAS
export interface EntradaMemoriaGestorSalida {
  // Identificación del residuo
  codigo_ler: string;
  descripcion_residuo: string;
  cantidad_toneladas: number;

  // Destino del residuo
  nima_destino?: string;
  nif_destino: string;
  razon_social_destino: string;
  nombre_centro_destino: string;
  tipo_inscripcion_destino?: string;
  provincia_destino?: string;
  codigo_provincia_destino?: string;
  municipio_destino?: string;
  pais_destino: string;
  codigo_pais_destino: string;
  codigo_di?: string;
  codigo_operacion_rd: string;
  codigo_operacion_rd_4cifras?: string;

  // Organización de la gestión
  srap?: boolean;
  nif_srap?: string;
  nombre_srap?: string;
  nima_srap?: string;
}

// Memoria Anual de Negociantes, Transportistas, Agentes
export interface EntradaMemoriaNegocianteTransportistaAgente {
  // Identificación del residuo
  codigo_ler: string;
  descripcion_residuo: string;
  cantidad_toneladas: number;

  // Procedencia
  nima_origen?: string;
  nif_origen: string;
  razon_social_origen: string;
  nombre_centro_origen: string;
  tipo_inscripcion_origen?: string;
  provincia_origen?: string;
  codigo_provincia_origen?: string;
  municipio_origen?: string;
  pais_origen: string;
  codigo_pais_origen: string;

  // Destino
  nima_destino?: string;
  nif_destino: string;
  razon_social_destino: string;
  nombre_centro_destino: string;
  tipo_inscripcion_destino?: string;
  codigo_operacion_rd_destino: string;
  codigo_operacion_rd_4cifras_destino?: string;
  provincia_destino?: string;
  codigo_provincia_destino?: string;
  municipio_destino?: string;
  pais_destino: string;
  codigo_pais_destino: string;
  codigo_di?: string;
}

// =====================================================
// UTILITY TYPES
// =====================================================

export type TipoEmpresa = 'productor' | 'gestor' | 'transportista' | 'negociante' | 'agente';
export type TipoContrato = 'tratamiento' | 'recogida' | 'transporte' | 'valoracion' | 'eliminacion';
export type EstadoContrato = 'borrador' | 'vigente' | 'finalizado' | 'cancelado';
export type CategoriaResiduo = 'no-peligroso' | 'peligroso';
export type EstadoFisico = 'solido' | 'liquido' | 'pastoso' | 'gaseoso';
export type UnidadMedida = 'kg' | 'toneladas' | 'litros' | 'm3' | 'unidades';

// =====================================================
// ENVIRONMENTAL AUTHORIZATIONS & SCOPE MATRIX
// =====================================================

export interface AuthorizationWasteCode {
  id: number;
  authorization_id: number;
  codigo_ler: string;
  descripcion_ler?: string;
  operaciones_tratamiento: string[]; // Ej: ['R01', 'R13']
  capacidad_anual_toneladas?: number;
  created_at: string;
}

export interface AuthorizationWasteCodeFormData {
  codigo_ler: string;
  descripcion_ler?: string;
  operaciones_tratamiento: string[];
  capacidad_anual_toneladas?: number;
}

export interface EnvironmentalAuthorization {
  id: number;
  user_id: string;
  company_id: number;
  production_center_id?: number | null;
  numero_autorizacion: string;
  titulo: string;
  organismo_emisor?: string;
  fecha_emision?: string;
  fecha_vencimiento?: string;
  es_indefinida: boolean;
  archivo_url?: string;
  notas?: string;
  activo: boolean;
  created_at: string;
  updated_at: string;

  // Relaciones
  company?: Company;
  production_center?: ProductionCenter;
  waste_codes?: AuthorizationWasteCode[];
}

export interface EnvironmentalAuthorizationFormData {
  company_id: number;
  production_center_id?: number | null;
  numero_autorizacion: string;
  titulo: string;
  organismo_emisor?: string;
  fecha_emision?: string;
  fecha_vencimiento?: string;
  es_indefinida?: boolean;
  archivo_url?: string;
  notas?: string;
  pin_acceso?: string;
  pwa_habilitado?: boolean;
  activo?: boolean;
  waste_codes?: AuthorizationWasteCodeFormData[];
}

// =====================================================
// ARCHIVO CRONOLÓGICO (ART. 64 LEY 7/2022)
// =====================================================

export type TipoOperacionCronologica =
  | 'produccion_interna'
  | 'salida_traslado'
  | 'entrada_recepcion'
  | 'tratamiento_interno'
  | 'merma_ajuste';

export interface ChronologicalEntry {
  id: number;
  user_id: string;
  company_id?: number | null;
  production_center_id?: number | null;
  numero_asiento: string;
  fecha: string;
  fecha_hora_movimiento?: string | null;
  tipo_operacion: TipoOperacionCronologica;
  codigo_ler: string;
  descripcion_residuo: string;
  peligrosidad: 'no-peligroso' | 'peligroso';
  codigo_hp?: string[] | null;
  estado_fisico?: 'solido' | 'liquido' | 'pastoso' | 'gaseoso' | null;
  cantidad_kg: number;
  cantidad_t?: number;
  envase_tipo?: string | null;
  envase_unidades?: number | null;
  contenedor_detalles?: ContainerSpecification[] | null;
  fecha_inicio_deposito?: string | null;

  // Procedencia / Origen
  origen_tipo?: string;
  origen_nif?: string | null;
  origen_razon_social?: string | null;
  origen_nima?: string | null;
  origen_direccion?: string | null;
  origen_municipio?: string | null;
  origen_provincia?: string | null;

  // Transportista
  transportista_nif?: string | null;
  transportista_razon_social?: string | null;
  transportista_nima?: string | null;
  transportista_matricula?: string | null;

  // Destino
  destino_tipo?: string;
  destino_nif?: string | null;
  destino_razon_social?: string | null;
  destino_nima?: string | null;
  destino_autorizacion?: string | null;
  destino_direccion?: string | null;
  destino_municipio?: string | null;
  destino_provincia?: string | null;

  // Tratamiento
  operacion_rd?: string | null;
  operacion_rd_descripcion?: string | null;

  // Vínculos
  identification_document_id?: number | null;
  numero_documento_referencia?: string | null;
  observaciones?: string | null;

  created_at: string;
  updated_at: string;

  // Relaciones opcionales expandidas
  production_center?: ProductionCenter;
}

export interface ChronologicalEntryFormData {
  company_id?: number | null;
  production_center_id?: number | null;
  fecha: string;
  fecha_hora_movimiento?: string | null;
  tipo_operacion: TipoOperacionCronologica;
  codigo_ler: string;
  descripcion_residuo: string;
  peligrosidad: 'no-peligroso' | 'peligroso';
  codigo_hp?: string[];
  estado_fisico?: 'solido' | 'liquido' | 'pastoso' | 'gaseoso';
  cantidad_kg: number;
  envase_tipo?: string;
  envase_unidades?: number;
  contenedor_detalles?: ContainerSpecification[];
  fecha_inicio_deposito?: string;

  origen_tipo?: string;
  origen_nif?: string;
  origen_razon_social?: string;
  origen_nima?: string;
  origen_direccion?: string;
  origen_municipio?: string;
  origen_provincia?: string;

  transportista_nif?: string;
  transportista_razon_social?: string;
  transportista_nima?: string;
  transportista_matricula?: string;

  destino_tipo?: string;
  destino_nif?: string;
  destino_razon_social?: string;
  destino_nima?: string;
  destino_autorizacion?: string;
  destino_direccion?: string;
  destino_municipio?: string;
  destino_provincia?: string;

  operacion_rd?: string;
  operacion_rd_descripcion?: string;

  identification_document_id?: number | null;
  numero_documento_referencia?: string;
  observaciones?: string;
  idempotency_key?: string;
}

export interface ChronologicalStats {
  total_asientos: number;
  total_kg: number;
  total_t: number;
  kg_peligrosos: number;
  kg_no_peligrosos: number;
  por_operacion: Record<TipoOperacionCronologica, { count: number; kg: number; t: number }>;
  resumen_ler: Array<{
    codigo_ler: string;
    descripcion: string;
    peligrosidad: string;
    cantidad_kg: number;
    cantidad_t: number;
    movimientos: number;
  }>;
}

// =====================================================
// OPERACIONES COMERCIALES (NEGOCIANTE Y AGENTE)
// =====================================================

export type EstadoOperacionComercial =
  | 'borrador'
  | 'abierta'
  | 'en_transito'
  | 'completada'
  | 'liquidada'
  | 'cancelada';

export type TipoPrecioOperacion = 'por_tonelada' | 'lote_fijo' | 'por_kg';

export type ModalidadPosesionComercial =
  | 'intermediacion_sin_posesion'
  | 'almacenamiento_planta_propia';

export type TipoDocumentoOperacion =
  | 'di_externo'
  | 'mandato_operador'
  | 'albaran_bascula'
  | 'contrato_tratamiento'
  | 'factura'
  | 'otro';

export interface CommercialOperationDocument {
  id: string;
  tipo: TipoDocumentoOperacion;
  nombre: string;
  emisor: string;
  fecha: string;
  procedencia: 'externo' | 'interno';
  url?: string;
  hash_sha256?: string;
  notas?: string;
}

export interface CommercialMaterialLine {
  id: string;
  codigo_ler: string;
  descripcion_residuo: string;
  peligrosidad: 'no-peligroso' | 'peligroso';
  cantidad_t: number;
  tipo_precio: TipoPrecioOperacion;
  precio_unitario_compra: number;
  precio_unitario_venta: number;
  di_referencia?: string;
}

export interface CommercialInterventionMeta {
  modalidad_posesion: ModalidadPosesionComercial;
  actua_como_operador: boolean;
  mandato_referencia?: string;
  mandato_fecha?: string;
  mandato_otorgante?: string;
  documentos: CommercialOperationDocument[];
  lineas_materiales?: CommercialMaterialLine[];
}

export interface CommercialOperation {
  id: number;
  user_id: string;
  company_id?: number | null;
  numero_operacion: string;
  fecha: string;
  estado: EstadoOperacionComercial;
  modalidad_posesion?: ModalidadPosesionComercial;
  actua_como_operador?: boolean;
  mandato_referencia?: string | null;
  mandato_fecha?: string | null;
  mandato_otorgante?: string | null;
  documentos_adjuntos?: CommercialOperationDocument[];
  lineas_materiales?: CommercialMaterialLine[];

  // Flujo Físico
  origen_productor_id?: number | null;
  origen_center_id?: number | null;
  origen_nombre_personalizado?: string | null;
  origen_nima?: string | null;
  origen_cif?: string | null;

  destino_gestor_id?: number | null;
  destino_nombre_personalizado?: string | null;
  destino_nima?: string | null;
  destino_cif?: string | null;
  destino_autorizacion?: string | null;

  transportista_id?: number | null;
  transportista_nombre_personalizado?: string | null;
  transportista_cif?: string | null;
  transportista_matricula?: string | null;

  // Residuo
  codigo_ler: string;
  descripcion_residuo: string;
  peligrosidad: 'no-peligroso' | 'peligroso';
  operacion_rd?: string | null;

  cantidad_estimada_t: number;
  cantidad_real_t?: number | null;

  identification_document_id?: number | null;
  numero_albaran_gestor?: string | null;

  // Flujo Comercial Compra
  proveedor_comercial_id?: number | null;
  proveedor_razon_social?: string | null;
  proveedor_cif?: string | null;
  tipo_precio_compra: TipoPrecioOperacion;
  precio_unitario_compra: number;
  coste_compra_total: number;
  factura_compra_ref?: string | null;
  estado_pago_compra: 'pendiente' | 'pagado' | 'no_aplica';

  // Flujo Comercial Venta
  cliente_comercial_id?: number | null;
  cliente_razon_social?: string | null;
  cliente_cif?: string | null;
  tipo_precio_venta: TipoPrecioOperacion;
  precio_unitario_venta: number;
  ingreso_venta_total: number;
  factura_venta_ref?: string | null;
  estado_cobro_venta: 'pendiente' | 'cobrado' | 'no_aplica';

  // Logística y Costes
  coste_transporte: number;
  otros_costes: number;
  descripcion_otros_costes?: string | null;

  // Rentabilidad
  margen_bruto_total: number;
  margen_unitario_tonelada: number;
  porcentaje_margen: number;

  observaciones?: string | null;
  idempotency_key?: string | null;
  created_at: string;
  updated_at: string;

  // Relaciones expandidas opcionales
  origen_productor?: Company;
  origen_center?: ProductionCenter;
  destino_gestor?: Company;
  transportista?: Company;
  proveedor_comercial?: Company;
  cliente_comercial?: Company;
  identification_document?: IdentificationDocument;
}

export interface CommercialOperationFormData {
  company_id?: number | null;
  fecha: string;
  estado?: EstadoOperacionComercial;
  modalidad_posesion?: ModalidadPosesionComercial;
  actua_como_operador?: boolean;
  mandato_referencia?: string;
  mandato_fecha?: string;
  mandato_otorgante?: string;
  documentos_adjuntos?: CommercialOperationDocument[];
  lineas_materiales?: CommercialMaterialLine[];

  // Flujo Físico
  origen_productor_id?: number | null;
  origen_center_id?: number | null;
  origen_nombre_personalizado?: string;
  origen_nima?: string;
  origen_cif?: string;

  destino_gestor_id?: number | null;
  destino_nombre_personalizado?: string;
  destino_nima?: string;
  destino_cif?: string;
  destino_autorizacion?: string;

  transportista_id?: number | null;
  transportista_nombre_personalizado?: string;
  transportista_cif?: string;
  transportista_matricula?: string;

  codigo_ler: string;
  descripcion_residuo: string;
  peligrosidad: 'no-peligroso' | 'peligroso';
  operacion_rd?: string;

  cantidad_estimada_t: number;
  cantidad_real_t?: number;

  identification_document_id?: number | null;
  numero_albaran_gestor?: string;

  // Flujo Comercial Compra
  proveedor_comercial_id?: number | null;
  proveedor_razon_social?: string;
  proveedor_cif?: string;
  tipo_precio_compra: TipoPrecioOperacion;
  precio_unitario_compra: number;
  coste_compra_total?: number;
  factura_compra_ref?: string;
  estado_pago_compra?: 'pendiente' | 'pagado' | 'no_aplica';

  // Flujo Comercial Venta
  cliente_comercial_id?: number | null;
  cliente_razon_social?: string;
  cliente_cif?: string;
  tipo_precio_venta: TipoPrecioOperacion;
  precio_unitario_venta: number;
  ingreso_venta_total?: number;
  factura_venta_ref?: string;
  estado_cobro_venta?: 'pendiente' | 'cobrado' | 'no_aplica';

  coste_transporte?: number;
  otros_costes?: number;
  descripcion_otros_costes?: string;

  observaciones?: string;
  idempotency_key?: string;
}

export interface CommercialOperationStats {
  total_operaciones: number;
  toneladas_totales: number;
  facturacion_total: number;
  costes_totales: number;
  margen_bruto_total: number;
  margen_medio_tonelada: number;
  por_estado: Record<EstadoOperacionComercial, number>;
}

// =====================================================
// BLOQUE 7B: CHATARRERÍA Y ENTRADAS DE BÁSCULA MULTIMATERIAL (UXDEV-09)
// =====================================================

export interface ScrapYardMaterialLine {
  id: string;
  codigo_ler: string;
  descripcion_residuo: string;
  peligrosidad: 'no-peligroso' | 'peligroso';
  operacion_rd?: string;
  peso_kg: number;
  precio_eur_kg?: number;
  subtotal_eur?: number;
  asiento_id?: number;
  asiento_numero?: string;
}

export interface ScrapYardEntryFormData {
  fecha: string;
  ticket_numero?: string;
  proveedor_tipo: 'particular' | 'empresa';
  proveedor_nombre: string;
  proveedor_nif: string;
  proveedor_direccion?: string;
  proveedor_municipio?: string;
  proveedor_provincia?: string;
  vehiculo_matricula?: string;
  production_center_id?: number;
  lineas: ScrapYardMaterialLine[];
  observaciones?: string;
}

export interface ScrapYardEntry extends ScrapYardEntryFormData {
  id: string;
  user_id: string;
  company_id?: number;
  ticket_numero: string;
  total_kg: number;
  total_importe_eur: number;
  created_at: string;
}

// =====================================================
// BLOQUE 8: INTEGRACIONES (SIRA / e3l, HOLDED) Y AUDITORÍA
// =====================================================

export type SiraSubmissionStatus =
  | 'documento_interno'
  | 'xml_generado'
  | 'xml_validado'
  | 'presentado'
  | 'acuse_oficial'
  | 'pendiente'
  | 'enviado'
  | 'aceptado'
  | 'rechazado'
  | 'error';
export type SiraSubmissionType = 'di' | 'notificacion_previa' | 'memoria_anual';

export interface SiraSubmission {
  id: number;
  user_id?: string | null;
  company_id?: number | null;
  identification_document_id?: number | null;
  tipo_envio: SiraSubmissionType;
  estado: SiraSubmissionStatus;
  xml_enviado?: string | null;
  xml_respuesta?: string | null;
  codigo_acuse?: string | null;
  mensaje_error?: string | null;
  intentos: number;
  ultimo_intento: string;
  created_at: string;
  updated_at: string;

  // Joined fields
  identification_document?: IdentificationDocument;
  company?: Company;
}

export type AuditLogEntity =
  | 'di'
  | 'contrato'
  | 'operacion_comercial'
  | 'empresa'
  | 'centro_produccion'
  | 'archivo_cronologico'
  | 'memoria_anual'
  | 'autorizacion'
  | 'deca'
  | 'integracion_sira'
  | 'integracion_holded';

export type AuditLogAction =
  | 'crear'
  | 'actualizar'
  | 'rectificar'
  | 'eliminar'
  | 'cambiar_estado'
  | 'recepcionar_pesada'
  | 'registrar_incidencia'
  | 'justificar_discrepancia'
  | 'sincronizar_sira'
  | 'sincronizar_holded'
  | 'exportar_archivo'
  | 'descargar_pdf'
  | 'invalidar_firmas'
  | 'recalcular_borrador';

export interface AuditLogEntry {
  id: number;
  user_id?: string | null;
  company_id?: number | null;
  entidad: AuditLogEntity;
  entidad_id?: string | null;
  accion: AuditLogAction;
  detalles: Record<string, any>;
  ip_address?: string | null;
  created_at: string;
}

// =====================================================
// MODO ADMINISTRADOR DE PLATAFORMA (SUPERADMIN)
// =====================================================

export interface PlatformOverviewStats {
  totalCompanies: number;
  myCompanies: number;
  totalUsers: number;
  totalDIs: number;
  totalContracts: number;
  totalCenters: number;
  totalToneladas: number;
}

export interface PlatformCompanyRecord extends Company {
  user_email?: string;
  user_name?: string;
  user_created_at?: string;
  user_last_sign_in_at?: string | null;
  user_is_trial?: boolean;
  user_trial_expires_at?: string | null;
  centers_count?: number;
  dis_count?: number;
  contracts_count?: number;
  total_toneladas?: number;
  last_operation_at?: string | null;
  blocked_at?: string | null;
  blocked_reason?: string | null;
  delegation?: AdminDelegationSummary | null;
}

export interface CompanyAuditDetail {
  company: Company;
  userProfile?: {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
    role?: string;
    created_at?: string;
  } | null;
  productionCenters: ProductionCenter[];
  recentDIs: IdentificationDocument[];
  contracts: WasteContract[];
  authorizations: any[];
  stats: {
    totalDIs: number;
    totalContracts: number;
    totalCenters: number;
    totalTonsEstimated: number;
  };
}

// =====================================================
// PRIOR NOTIFICATION (Notificación Previa de Traslado - NT)
// =====================================================

export type TipoNotificacionPrevia = 'general' | 'individual' | 'puntual';
export type TipoTrasladoNT = 'autonomico' | 'interautonomico' | 'nacional' | 'intracomunitario';
export type EstadoNotificacionPrevia =
  | 'borrador'
  | 'validada_sira'
  | 'enviada_sira'
  | 'aceptada'
  | 'rechazada'
  | 'caducada';

export interface PriorNotification {
  id: number;
  user_id: string;
  company_id: number;
  production_center_id?: number;

  numero_notificacion: string;
  tipo_notificacion: TipoNotificacionPrevia;
  tipo_traslado: TipoTrasladoNT;
  numero_traslados_previstos?: number;
  frecuencia?: string;

  fecha_notificacion: string;
  fecha_inicio: string;
  fecha_fin: string;

  // Operador
  operador_cif: string;
  operador_razon_social: string;
  operador_nima?: string;
  operador_direccion?: string;
  operador_municipio?: string;
  operador_provincia?: string;
  operador_codigo_postal?: string;
  operador_telefono?: string;
  operador_email?: string;

  // Productor
  productor_cif: string;
  productor_razon_social: string;
  productor_nima?: string;
  productor_direccion?: string;
  productor_municipio?: string;
  productor_provincia?: string;
  productor_codigo_postal?: string;
  productor_telefono?: string;
  productor_email?: string;

  // Gestor
  gestor_cif: string;
  gestor_razon_social: string;
  gestor_nima?: string;
  gestor_numero_autorizacion?: string;
  gestor_direccion?: string;
  gestor_municipio?: string;
  gestor_provincia?: string;
  gestor_codigo_postal?: string;
  gestor_telefono?: string;
  gestor_email?: string;

  // Transportista
  transportista_cif?: string;
  transportista_razon_social?: string;
  transportista_nima?: string;
  transportista_direccion?: string;
  transportista_municipio?: string;
  transportista_provincia?: string;
  transportista_codigo_postal?: string;
  transportista_telefono?: string;
  transportista_email?: string;

  // Residuo
  codigo_ler: string;
  descripcion_residuo: string;
  peligrosidad: 'no-peligroso' | 'peligroso';
  operacion_tratamiento: string;
  estado_fisico: 'solido' | 'liquido' | 'pastoso' | 'gaseoso';
  caracteristica_peligrosidad?: string;
  cantidad_estimada_kg: number;

  // Instalación de Tratamiento Posterior (obligatoria si operacion_tratamiento es intermedia R12/R13/D13/D14/D15)
  destino_posterior_razon_social?: string;
  destino_posterior_cif?: string;
  destino_posterior_nima?: string;
  destino_posterior_operacion_rd?: string;

  // Integración SIRA
  estado: EstadoNotificacionPrevia;
  sira_id?: string;
  sira_envio_fecha?: string;
  sira_error_detalles?: string;
  notas?: string;

  // Relaciones
  company?: Company;
  production_center?: ProductionCenter;

  created_at: string;
  updated_at: string;
}

// =====================================================
// ORIENTACIONES NORMATIVAS (RD 764/2026, LEY 7/2022, CONTENEDORES)
// =====================================================

export type NimaVerificationStatus =
  | 'pendiente_verificar'
  | 'formato_valido'
  | 'verificado'
  | 'incidencia'
  | 'invalido';

export type OfficialRegistrationCode =
  | 'P01'
  | 'P02'
  | 'P03'
  | 'G01'
  | 'G02'
  | 'G04'
  | 'G05'
  | 'E01'
  | 'E02'
  | 'T01'
  | 'T02'
  | 'N01'
  | 'N02'
  | 'A01'
  | 'A02';

export interface CenterRegistration {
  id?: string;
  tipo_inscripcion?: OfficialRegistrationCode;
  codigo_inscripcion?: OfficialRegistrationCode;
  numero_inscripcion: string;
  organismo?: string;
  fecha_inscripcion?: string;
  estado?: 'vigente' | 'en_tramite' | 'suspendida' | 'baja';
  ler_autorizados?: string[];
  operaciones_R_D?: string[];
  documento_acreditativo?: string;
  fecha_ultima_verificacion?: string;
}

export interface OwnershipTransferRecord {
  fecha_transmision?: string;
  fecha_cambio_titularidad?: string;
  nif_anterior?: string;
  previous_owner_nif?: string;
  razon_social_anterior?: string;
  previous_owner_razon_social?: string;
  nif_nuevo?: string;
  new_owner_nif?: string;
  razon_social_nueva?: string;
  new_owner_razon_social?: string;
  mantiene_nima?: boolean;
  preserved_nima?: string;
  expediente_administrativo?: string;
  observaciones?: string;
}

export type PhysicalContainerTypeId =
  | 'contenedor_metalico_abierto'
  | 'contenedor_metalico_cerrado'
  | 'contenedor_metalico_obra'
  | 'contenedor_gancho_cuba'
  | 'banera_basculante'
  | 'autocompactador'
  | 'contenedor_autocompactador'
  | 'contenedor_ruedas_eurocontenedor'
  | 'contenedor_movil_2_4_ruedas'
  | 'contenedor_isotermo_refrigerado'
  | 'contenedor_especifico_biosanitario'
  | 'iglu_recogida_selectiva'
  | 'jaula_metalica_raee'
  | 'jaula_contenedor_malla'
  | 'big_bag_saco_flexible'
  | 'big_bag'
  | 'saco_bolsa'
  | 'bidon_tambor'
  | 'garrafa_recipiente_pequeno'
  | 'garrafa_jerrican'
  | 'grg_ibc'
  | 'cisterna_deposito'
  | 'cisterna_tanque_movil'
  | 'pale_palot_caja_pale'
  | 'pallet_paletizado_retractilado'
  | 'fardo_bala_prensada'
  | 'cubeto_recipiente_retencion'
  | 'caja_contenedor_plastico'
  | 'caja_cajon'
  | 'granel_acopio_sin_contenedor'
  | 'granel_sin_envase'
  | 'otro';

export type ContainerMaterial =
  | 'PEAD_plastico'
  | 'acero_metal'
  | 'carton'
  | 'madera'
  | 'rafia_textil'
  | 'compuesto'
  | 'sin_envase'
  | 'otro';

export interface ContainerSpecification {
  tipo?: PhysicalContainerTypeId;
  tipo_contenedor?: PhysicalContainerTypeId;
  descripcion_personalizada?: string;
  proponer_nuevo_tipo?: boolean;
  material?: ContainerMaterial | string;
  capacidad_valor?: number;
  capacidad_unidad?: 'L' | 'm3' | 'kg';
  numero_unidades: number;
  peso_estimado_kg?: number;
  densidad_kg_m3?: number;
  ubicacion?: string;
  codigo_ler?: string;
  fecha_inicio_deposito?: string;
  compatibilidad_quimica?: boolean;
  estanqueidad_retencion?: boolean;
  etiquetado_reglamentario?: boolean;
  verificaciones_rp?: {
    compatibilidad_quimica: boolean;
    estanqueidad_retencion: boolean;
    etiquetado_reglamentario: boolean;
  };
}

export type LegalObligationStatus =
  | 'cumple'
  | 'pendiente_acreditar'
  | 'no_aplica'
  | 'incidencia';

export interface LegalObligationItem {
  id: string;
  perfil?: CompanyRole | 'consultor';
  titulo: string;
  normativa_referencia?: string;
  fuente_legal?: string;
  estado: LegalObligationStatus;
  exigible?: boolean;
  bloqueante?: boolean;
  justificacion: string;
  fecha_limite?: string;
  accion_recomendada?: string;
}

