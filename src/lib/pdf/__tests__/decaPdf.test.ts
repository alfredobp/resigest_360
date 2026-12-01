import { generateDecaPDF, resolveCarrierAuthorizationDisplay } from '../decaPdf';
import type { DecaDocument } from '@/types/deca';

describe('decaPdf (TR-06: referencias administrativas verificables sin textos fabricados)', () => {
  it('nunca fabrica "Inscrito en registro" cuando faltan autorización y NIMA', () => {
    const display = resolveCarrierAuthorizationDisplay({
      transportista_autorizacion: '',
      transportista_nima: undefined,
    });

    expect(display.hasVerifiableReference).toBe(false);
    expect(display.habilitacionValue).not.toMatch(/inscrito en registro/i);
    expect(display.habilitacionValue).toContain('No consignada');
    expect(display.nimaValue).toBe('No consta');
  });

  it('diferencia explícitamente autorización de transporte y NIMA ambiental cuando existen', () => {
    const both = resolveCarrierAuthorizationDisplay({
      transportista_autorizacion: 'T-AN-2026/0042',
      transportista_nima: '1100042001',
    });
    expect(both.hasVerifiableReference).toBe(true);
    expect(both.habilitacionValue).toBe('T-AN-2026/0042');
    expect(both.nimaValue).toBe('1100042001');

    const onlyNima = resolveCarrierAuthorizationDisplay({
      transportista_autorizacion: '',
      transportista_nima: '1100042001',
    });
    expect(onlyNima.hasVerifiableReference).toBe(true);
    expect(onlyNima.habilitacionValue).toContain('No consignada');
    expect(onlyNima.nimaValue).toBe('1100042001');
  });

  it('genera PDF binario sin contener la cadena "Inscrito en registro" cuando faltan referencias', async () => {
    const deca = {
      id: 1,
      user_id: 'u1',
      numero_deca: 'DECA-2026-00001',
      version: 1,
      is_vigente: true,
      token: 'dca_test_token',
      cargador_razon_social: 'Cargador Prueba S.L.',
      cargador_nif: 'B11223344',
      cargador_domicilio: 'Calle Prueba 1',
      transportista_razon_social: 'Transportes Prueba S.L.',
      transportista_nif: 'B99887766',
      transportista_autorizacion: '',
      transportista_nima: '',
      origen_direccion: 'Calle Prueba 1',
      origen_municipio: 'Cádiz',
      origen_provincia: 'Cádiz',
      destino_direccion: 'Calle Destino 2',
      destino_municipio: 'Jerez',
      destino_provincia: 'Cádiz',
      naturaleza_mercancia: 'Palets madera',
      peso_kg: 1000,
      matricula_tractora: '1234BBB',
      fecha_transporte: '2026-11-30',
      estado: 'vigente',
      created_at: '2026-11-30T10:00:00Z',
      updated_at: '2026-11-30T10:00:00Z',
    } as DecaDocument;

    const pdfDoc = await generateDecaPDF(deca, 'https://resigest.test/api/deca/dca_test_token');
    const rawPdfText = pdfDoc.output();
    expect(rawPdfText).not.toContain('Inscrito en registro');
    expect(rawPdfText).toContain('DECA-2026-00001');
  });
});
