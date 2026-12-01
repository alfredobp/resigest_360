const mockSupabase = {
  auth: {
    getUser: jest.fn(),
  },
  from: jest.fn(),
};

jest.mock('@/lib/supabase/client', () => ({
  createClient: () => mockSupabase,
}));

jest.mock('@/services/tenantContextService', () => ({
  applyTenantScope: jest.fn((q: any, userId: string, companyId?: number | null) => {
    if (companyId) return q.eq('company_id', companyId);
    return q.eq('user_id', userId);
  }),
  getActiveCompanyCookie: jest.fn(() => 42),
}));

import {
  buildPickupPayloadFromFavorite,
  buildRepeatPayloadFromDeca,
  carrierFavoriteService,
  type CarrierServiceFavorite,
} from '../carrierFavoriteService';
import type { DecaDocument } from '@/types/deca';

describe('carrierFavoriteService (TR-07: favoritos y repetición segura sin copiar documentos cerrados)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('buildRepeatPayloadFromDeca nunca copia identificadores, tokens, fechas cerradas ni firmas', () => {
    const oldDeca = {
      id: 99,
      user_id: 'u1',
      numero_deca: 'DECA-2026-00001',
      version: 2,
      is_vigente: true,
      token: 'dca_secret_old_token',
      cargador_razon_social: 'Talleres Cádiz S.L.',
      cargador_nif: 'B11002233',
      cargador_domicilio: 'Calle Puerto 1',
      origen_direccion: 'Calle Puerto 1',
      origen_municipio: 'Cádiz',
      origen_provincia: 'Cádiz',
      destino_direccion: 'Planta Reciclaje Sur',
      destino_municipio: 'Jerez',
      destino_provincia: 'Cádiz',
      naturaleza_mercancia: 'Palets de madera',
      codigo_ler: '15 01 03',
      peso_kg: 1500,
      matricula_tractora: '1234BBB',
      conductor_nombre: 'Luis',
      fecha_transporte: '2026-05-10',
      fecha_finalizacion: '2026-05-10T16:00:00Z',
      hora_cierre: '16:00',
      firma_conductor_url: 'https://storage/firma.png',
      estado: 'finalizado',
    } as DecaDocument;

    const repeat = buildRepeatPayloadFromDeca(oldDeca, '2026-11-30');
    expect(repeat.cargador_razon_social).toBe('Talleres Cádiz S.L.');
    expect(repeat.destino_municipio).toBe('Jerez');
    expect(repeat.fecha_transporte).toBe('2026-11-30');
    expect(repeat.estado).toBe('vigente');
    expect(repeat.peso_kg).toBeUndefined();
    expect((repeat as any).numero_deca).toBeUndefined();
    expect((repeat as any).token).toBeUndefined();
    expect((repeat as any).fecha_finalizacion).toBeUndefined();
    expect((repeat as any).firma_conductor_url).toBeUndefined();
  });

  it('buildPickupPayloadFromFavorite prepara los campos reutilizables con la fecha nueva', () => {
    const fav = {
      id: 5,
      user_id: 'u1',
      company_id: 42,
      nombre: 'Ruta habitual Cádiz',
      cargador_razon_social: 'Cliente A',
      cargador_nif: 'B12345678',
      cargador_domicilio: 'Calle 1',
      origen_direccion: 'Calle 1',
      origen_municipio: 'Cádiz',
      origen_provincia: 'Cádiz',
      destino_direccion: 'Planta B',
      destino_municipio: 'Sevilla',
      destino_provincia: 'Sevilla',
      naturaleza_mercancia: 'Cartón',
      codigo_ler: '15 01 01',
      es_residuo_peligroso: false,
      peso_habitual_kg: 800,
      matricula_tractora: '5678CCC',
      created_at: '',
      updated_at: '',
    } as CarrierServiceFavorite;

    const payload = buildPickupPayloadFromFavorite(fav, '2026-12-01');
    expect(payload.cargador_razon_social).toBe('Cliente A');
    expect(payload.peso_kg).toBe(800);
    expect(payload.fecha_transporte).toBe('2026-12-01');
  });

  it('getAll exige autenticación y aplica aislamiento por empresa', async () => {
    mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    await expect(carrierFavoriteService.getAll()).rejects.toThrow('Usuario no autenticado');

    mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: { id: 'u1' } } });
    const orderMock = jest.fn().mockResolvedValue({ data: [{ id: 1, nombre: 'Fav 1' }], error: null });
    const eqMock = jest.fn().mockReturnValue({ order: orderMock });
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({ eq: eqMock }),
    });

    const list = await carrierFavoriteService.getAll(42);
    expect(eqMock).toHaveBeenCalledWith('company_id', 42);
    expect(list).toHaveLength(1);
  });

  it('getAll lanza error descriptivo si falla Supabase', async () => {
    mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: { id: 'u1' } } });
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          order: jest.fn().mockResolvedValue({ data: null, error: { message: 'DB error' } }),
        }),
      }),
    });

    await expect(carrierFavoriteService.getAll(42)).rejects.toThrow('DB error');
  });

  it('create valida campos obligatorios e inserta con user_id y company_id', async () => {
    mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    await expect(
      carrierFavoriteService.create({} as any)
    ).rejects.toThrow('Usuario no autenticado');

    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
    await expect(
      carrierFavoriteService.create({ nombre: '   ' } as any)
    ).rejects.toThrow('nombre del favorito');

    await expect(
      carrierFavoriteService.create({ nombre: 'Ruta 1', cargador_razon_social: '' } as any)
    ).rejects.toThrow('cliente cargador');

    const singleMock = jest.fn().mockResolvedValue({
      data: { id: 10, nombre: 'Ruta Cádiz' },
      error: null,
    });
    const insertMock = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({ single: singleMock }),
    });
    mockSupabase.from.mockReturnValue({ insert: insertMock });

    const created = await carrierFavoriteService.create({
      nombre: 'Ruta Cádiz',
      cargador_razon_social: 'Cliente A',
      cargador_nif: 'b11223344',
      cargador_domicilio: 'Dir 1',
      origen_direccion: 'Dir 1',
      origen_municipio: 'Cádiz',
      origen_provincia: 'Cádiz',
      destino_direccion: 'Dir 2',
      destino_municipio: 'Jerez',
      destino_provincia: 'Cádiz',
      naturaleza_mercancia: 'Madera',
      es_residuo_peligroso: false,
    });

    expect(created.id).toBe(10);
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'u1',
        company_id: 42,
        cargador_nif: 'B11223344',
      })
    );

    // Error de inserción en Supabase
    singleMock.mockResolvedValueOnce({ data: null, error: { message: 'insert failed' } });
    await expect(
      carrierFavoriteService.create({
        nombre: 'Ruta Cádiz',
        cargador_razon_social: 'Cliente A',
        cargador_nif: 'B11223344',
        cargador_domicilio: 'Dir 1',
        origen_direccion: 'Dir 1',
        origen_municipio: 'Cádiz',
        origen_provincia: 'Cádiz',
        destino_direccion: 'Dir 2',
        destino_municipio: 'Jerez',
        destino_provincia: 'Cádiz',
        naturaleza_mercancia: 'Madera',
        es_residuo_peligroso: false,
      })
    ).rejects.toThrow('insert failed');
  });

  it('delete exige autenticación, aplica tenant scope y propaga errores', async () => {
    mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    await expect(carrierFavoriteService.delete(1)).rejects.toThrow('Usuario no autenticado');

    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
    const tenantEq = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.from.mockReturnValue({
      delete: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({ eq: tenantEq }),
      }),
    });

    await expect(carrierFavoriteService.delete(5)).resolves.toBeUndefined();
    expect(tenantEq).toHaveBeenCalledWith('company_id', 42);

    tenantEq.mockResolvedValueOnce({ error: { message: 'delete denied' } });
    await expect(carrierFavoriteService.delete(5)).rejects.toThrow('delete denied');
  });
});
