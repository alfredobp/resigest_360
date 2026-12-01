import { evaluatePickupCompliance } from '../pickupCompliance';

describe('pickupCompliance (TR-02 / TR-06: clasificación documental y responsables)', () => {
  it('reporta bloqueos obligatorios cuando faltan datos mínimos de recogida', () => {
    const res = evaluatePickupCompliance({
      formData: {},
      perfilOperativo: 'transportista',
    });

    expect(res.canIssueDeca).toBe(false);
    expect(res.canEmitDiDirectly).toBe(false);
    expect(res.counts.bloqueo).toBe(5);
    expect(res.findings.some((f) => f.id === 'missing-cargador' && f.responsible === 'Transportista')).toBe(true);
    expect(res.findings.some((f) => f.id === 'di-operator-required' && f.responsible === 'Operador del traslado')).toBe(true);
  });

  it('permite emitir DeCA pero nunca emitir DI como operador para transportista exclusivo', () => {
    const res = evaluatePickupCompliance({
      formData: {
        cargador_razon_social: 'Cliente Sur S.L.',
        cargador_nif: 'B11223344',
        cargador_domicilio: 'Polígono Norte 4',
        origen_direccion: 'Polígono Norte 4',
        origen_municipio: 'Jerez',
        origen_provincia: 'Cádiz',
        destino_direccion: 'Planta Tratamiento 2',
        destino_municipio: 'Cádiz',
        destino_provincia: 'Cádiz',
        destino_nima: '1100001234',
        naturaleza_mercancia: 'Palets de madera',
        codigo_ler: '15 01 03',
        peso_kg: 1200,
        matricula_tractora: '1234BBB',
        transportista_autorizacion: 'T-AN-2026/001',
      },
      perfilOperativo: 'transportista',
      roles: ['transportista'],
      destinationVerifiedInCatalog: true,
    });

    expect(res.canIssueDeca).toBe(true);
    expect(res.canEmitDiDirectly).toBe(false);
    expect(res.requiresPriorNotification).toBe(false);
    expect(res.counts.bloqueo).toBe(0);
    expect(res.findings.some((f) => f.id === 'di-link-recommended' && f.level === 'recomendacion')).toBe(true);
  });

  it('marca residuo peligroso / duda de composición, alertas de flota y datos sin verificar', () => {
    const res = evaluatePickupCompliance({
      formData: {
        cargador_razon_social: 'Industria Química S.A.',
        cargador_nif: 'A99887766',
        cargador_domicilio: 'Av. Puerto 9',
        origen_direccion: 'Av. Puerto 9',
        origen_municipio: 'Algeciras',
        origen_provincia: 'Cádiz',
        destino_direccion: 'Gestor RP',
        destino_municipio: 'Sevilla',
        destino_provincia: 'Sevilla',
        naturaleza_mercancia: 'Aceite industrial usado',
        codigo_ler: '13 02 05*',
        es_residuo_peligroso: true,
        peso_kg: 500,
        matricula_tractora: '4455CCC',
      },
      perfilOperativo: 'productor',
      roles: ['productor'],
      destinationVerifiedInCatalog: false,
      compositionDoubt: true,
      fleetAlerts: [
        {
          entityType: 'vehicle',
          entityId: 7,
          entityLabel: '4455CCC',
          documentType: 'ITV',
          expiryDate: '2026-01-01',
          daysRemaining: -10,
          status: 'caducado',
          message: 'ITV caducada',
        },
        {
          entityType: 'driver',
          entityId: 3,
          entityLabel: 'Juan',
          documentType: 'CAP',
          expiryDate: '2026-12-15',
          daysRemaining: 15,
          status: 'proximo',
          message: 'CAP próximo a caducar',
        },
      ],
    });

    expect(res.canIssueDeca).toBe(true);
    expect(res.canEmitDiDirectly).toBe(true);
    expect(res.requiresPriorNotification).toBe(true);
    expect(res.findings.some((f) => f.id === 'nt-required' && f.level === 'advertencia')).toBe(true);
    expect(res.findings.some((f) => f.id === 'composition-doubt')).toBe(true);
    expect(res.findings.some((f) => f.id === 'carrier-auth-unverified' && f.level === 'pendiente_verificar')).toBe(true);
    expect(res.findings.some((f) => f.id === 'destination-scope-unverified' && f.level === 'pendiente_verificar')).toBe(true);
    expect(res.findings.some((f) => f.id.includes('fleet-vehicle-7-ITV') && f.level === 'advertencia')).toBe(true);
    expect(res.findings.some((f) => f.id.includes('fleet-driver-3-CAP') && f.level === 'recomendacion')).toBe(true);
  });
});
