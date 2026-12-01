// ==============================================================================
// RESIGEST 360 - SERVICIO DE FAVORITOS Y REPETICIÓN DE SERVICIOS (TR-07)
// Guarda combinaciones reutilizables (cliente, origen, residuo/LER, destino,
// vehículo/conductor) sin copiar nunca documentos cerrados, fechas ni firmas.
// ==============================================================================

import { createClient } from '@/lib/supabase/client';
import { applyTenantScope, getActiveCompanyCookie } from '@/services/tenantContextService';
import type { DecaDocument, DecaFormData } from '@/types/deca';

const supabase = createClient();

export interface CarrierServiceFavorite {
  id: number;
  user_id: string;
  company_id: number;
  nombre: string;
  cargador_company_id?: number | null;
  cargador_razon_social: string;
  cargador_nif: string;
  cargador_domicilio: string;
  cargador_codigo_postal?: string | null;
  cargador_municipio?: string | null;
  cargador_provincia?: string | null;
  origen_direccion: string;
  origen_municipio: string;
  origen_provincia: string;
  origen_nima?: string | null;
  destino_company_id?: number | null;
  destino_razon_social?: string | null;
  destino_direccion: string;
  destino_municipio: string;
  destino_provincia: string;
  destino_nima?: string | null;
  naturaleza_mercancia: string;
  codigo_ler?: string | null;
  descripcion_ler?: string | null;
  es_residuo_peligroso: boolean;
  peso_habitual_kg?: number | null;
  vehicle_id?: number | null;
  driver_id?: number | null;
  matricula_tractora?: string | null;
  matricula_remolque?: string | null;
  conductor_nombre?: string | null;
  conductor_dni?: string | null;
  created_at: string;
  updated_at: string;
}

export type CarrierServiceFavoriteInput = Omit<
  CarrierServiceFavorite,
  'id' | 'user_id' | 'company_id' | 'created_at' | 'updated_at'
> & {
  company_id?: number | null;
};

/**
 * Extrae únicamente las referencias reutilizables de un DeCA histórico para
 * repetir un servicio habitual, garantizando que NUNCA copia números de documento,
 * tokens, fechas cerradas, firmas, estados ni pesos definitivos de báscula.
 */
export function buildRepeatPayloadFromDeca(
  deca: DecaDocument,
  todayIso?: string
): Partial<DecaFormData> {
  const fechaHoy = todayIso || new Date().toISOString().split('T')[0];
  return {
    cargador_razon_social: deca.cargador_razon_social || '',
    cargador_nif: deca.cargador_nif || '',
    cargador_domicilio: deca.cargador_domicilio || '',
    cargador_codigo_postal: deca.cargador_codigo_postal || '',
    cargador_municipio: deca.cargador_municipio || '',
    cargador_provincia: deca.cargador_provincia || '',
    origen_direccion: deca.origen_direccion || '',
    origen_codigo_postal: deca.origen_codigo_postal || '',
    origen_municipio: deca.origen_municipio || '',
    origen_provincia: deca.origen_provincia || '',
    origen_nima: deca.origen_nima || '',
    destino_direccion: deca.destino_direccion || '',
    destino_codigo_postal: deca.destino_codigo_postal || '',
    destino_municipio: deca.destino_municipio || '',
    destino_provincia: deca.destino_provincia || '',
    destino_nima: deca.destino_nima || '',
    naturaleza_mercancia: deca.naturaleza_mercancia || '',
    codigo_ler: deca.codigo_ler || '',
    descripcion_ler: deca.descripcion_ler || '',
    es_residuo_peligroso: Boolean(deca.es_residuo_peligroso),
    peso_kg: undefined, // El usuario siempre confirma la nueva cantidad
    matricula_tractora: deca.matricula_tractora || '',
    matricula_remolque: deca.matricula_remolque || '',
    conductor_nombre: deca.conductor_nombre || '',
    conductor_dni: deca.conductor_dni || '',
    conductor_telefono: deca.conductor_telefono || '',
    fecha_transporte: fechaHoy,
    estado: 'vigente',
    observaciones_reservas: '',
  };
}

/**
 * Convierte un favorito guardado en datos precargados para el asistente de Nueva Recogida.
 */
export function buildPickupPayloadFromFavorite(
  favorite: CarrierServiceFavorite,
  todayIso?: string
): Partial<DecaFormData> {
  const fechaHoy = todayIso || new Date().toISOString().split('T')[0];
  return {
    cargador_razon_social: favorite.cargador_razon_social,
    cargador_nif: favorite.cargador_nif,
    cargador_domicilio: favorite.cargador_domicilio,
    cargador_codigo_postal: favorite.cargador_codigo_postal || '',
    cargador_municipio: favorite.cargador_municipio || '',
    cargador_provincia: favorite.cargador_provincia || '',
    origen_direccion: favorite.origen_direccion,
    origen_municipio: favorite.origen_municipio,
    origen_provincia: favorite.origen_provincia,
    origen_nima: favorite.origen_nima || '',
    destino_direccion: favorite.destino_direccion,
    destino_municipio: favorite.destino_municipio,
    destino_provincia: favorite.destino_provincia,
    destino_nima: favorite.destino_nima || '',
    naturaleza_mercancia: favorite.naturaleza_mercancia,
    codigo_ler: favorite.codigo_ler || '',
    descripcion_ler: favorite.descripcion_ler || '',
    es_residuo_peligroso: Boolean(favorite.es_residuo_peligroso),
    peso_kg: favorite.peso_habitual_kg ?? undefined,
    matricula_tractora: favorite.matricula_tractora || '',
    matricula_remolque: favorite.matricula_remolque || '',
    conductor_nombre: favorite.conductor_nombre || '',
    conductor_dni: favorite.conductor_dni || '',
    fecha_transporte: fechaHoy,
    estado: 'vigente',
  };
}

export const carrierFavoriteService = {
  async getAll(companyId?: number | null): Promise<CarrierServiceFavorite[]> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Usuario no autenticado');

    const scopedCompanyId = companyId !== undefined ? companyId : getActiveCompanyCookie();
    const baseQuery = supabase
      .from('carrier_service_favorites')
      .select('*');

    const { data, error } = await applyTenantScope(baseQuery, user.id, scopedCompanyId)
      .order('updated_at', { ascending: false });

    if (error) {
      throw new Error(`Error al obtener favoritos de recogida: ${error.message}`);
    }

    return (data || []) as CarrierServiceFavorite[];
  },

  async create(input: CarrierServiceFavoriteInput): Promise<CarrierServiceFavorite> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Usuario no autenticado');

    const resolvedCompanyId = input.company_id ?? getActiveCompanyCookie();
    if (!resolvedCompanyId) {
      throw new Error('Selecciona una empresa activa antes de guardar un favorito.');
    }

    const nombre = (input.nombre || '').trim();
    if (!nombre) {
      throw new Error('El nombre del favorito es obligatorio.');
    }
    if (!input.cargador_razon_social?.trim() || !input.origen_direccion?.trim() || !input.destino_direccion?.trim()) {
      throw new Error('Debes indicar cliente cargador, dirección de origen y dirección de destino.');
    }

    const now = new Date().toISOString();
    const payload = {
      user_id: user.id,
      company_id: resolvedCompanyId,
      nombre,
      cargador_company_id: input.cargador_company_id ?? null,
      cargador_razon_social: input.cargador_razon_social.trim(),
      cargador_nif: (input.cargador_nif || '').trim().toUpperCase(),
      cargador_domicilio: input.cargador_domicilio.trim(),
      cargador_codigo_postal: input.cargador_codigo_postal?.trim() || null,
      cargador_municipio: input.cargador_municipio?.trim() || null,
      cargador_provincia: input.cargador_provincia?.trim() || null,
      origen_direccion: input.origen_direccion.trim(),
      origen_municipio: input.origen_municipio.trim(),
      origen_provincia: input.origen_provincia.trim(),
      origen_nima: input.origen_nima?.trim() || null,
      destino_company_id: input.destino_company_id ?? null,
      destino_razon_social: input.destino_razon_social?.trim() || null,
      destino_direccion: input.destino_direccion.trim(),
      destino_municipio: input.destino_municipio.trim(),
      destino_provincia: input.destino_provincia.trim(),
      destino_nima: input.destino_nima?.trim() || null,
      naturaleza_mercancia: input.naturaleza_mercancia.trim(),
      codigo_ler: input.codigo_ler?.trim() || null,
      descripcion_ler: input.descripcion_ler?.trim() || null,
      es_residuo_peligroso: Boolean(input.es_residuo_peligroso),
      peso_habitual_kg: input.peso_habitual_kg ?? null,
      vehicle_id: input.vehicle_id ?? null,
      driver_id: input.driver_id ?? null,
      matricula_tractora: input.matricula_tractora?.trim().toUpperCase() || null,
      matricula_remolque: input.matricula_remolque?.trim().toUpperCase() || null,
      conductor_nombre: input.conductor_nombre?.trim() || null,
      conductor_dni: input.conductor_dni?.trim().toUpperCase() || null,
      created_at: now,
      updated_at: now,
    };

    const { data, error } = await supabase
      .from('carrier_service_favorites')
      .insert(payload)
      .select()
      .single();

    if (error) {
      throw new Error(`Error al guardar favorito: ${error.message}`);
    }

    return data as CarrierServiceFavorite;
  },

  async delete(id: number): Promise<void> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Usuario no autenticado');

    const scopedCompanyId = getActiveCompanyCookie();
    const baseQuery = supabase
      .from('carrier_service_favorites')
      .delete()
      .eq('id', id);

    const { error } = await applyTenantScope(baseQuery, user.id, scopedCompanyId);
    if (error) {
      throw new Error(`Error al eliminar favorito: ${error.message}`);
    }
  },
};

export default carrierFavoriteService;
