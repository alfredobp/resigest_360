import {
  buildDraftKey,
  clearFormDraft,
  generateIdempotencyKey,
  loadFormDraft,
  purgeDrafts,
  saveFormDraft,
  stripSensitiveDraftFields,
  type DraftStorageLike,
} from '../draftStorage';

function createMemoryStorage(): DraftStorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    get length() {
      return store.size;
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
  };
}

describe('draftStorage (TR-03: recuperación de formularios y aislamiento multi-tenant)', () => {
  it('construye claves aisladas por usuario, empresa y formulario', () => {
    const k1 = buildDraftKey({ userId: 'usr-1', companyId: 10, formKey: 'vehicle_create' });
    const k2 = buildDraftKey({ userId: 'usr-1', companyId: 20, formKey: 'vehicle_create' });
    const k3 = buildDraftKey({ userId: 'usr-2', companyId: 10, formKey: 'vehicle_create' });
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).toContain('usr-1:10:vehicle_create');
  });

  it('elimina campos sensibles (contraseñas, PINs, tokens, API keys) antes de serializar', () => {
    const cleaned = stripSensitiveDraftFields({
      matricula: '1234-BBB',
      pin_acceso: '9999',
      sira_password: 'secret',
      holded_api_key: 'hk_live_123',
      token: 'dca_abc',
      nested: {
        notas: 'ok',
        access_token: 'tok',
        firma_conductor_url: 'data:image/png;base64,...',
      },
      arr: [{ ok: true, apiKey: 'hidden' }],
    });
    expect(cleaned).toEqual({
      matricula: '1234-BBB',
      nested: { notas: 'ok' },
      arr: [{ ok: true }],
    });
  });

  it('guarda y restaura borradores sin fugas al cambiar de empresa o usuario (P26)', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    saveFormDraft(
      { userId: 'usr-A', companyId: 1, formKey: 'deca_create' },
      { naturaleza_mercancia: 'Palets madera', pin_acceso: '1234' },
      { now, storage }
    );

    const restored = loadFormDraft<{ naturaleza_mercancia: string; pin_acceso?: string }>(
      { userId: 'usr-A', companyId: 1, formKey: 'deca_create' },
      { now: now + 1000, storage }
    );
    expect(restored?.data.naturaleza_mercancia).toBe('Palets madera');
    expect(restored?.data.pin_acceso).toBeUndefined();

    const otherCompany = loadFormDraft(
      { userId: 'usr-A', companyId: 2, formKey: 'deca_create' },
      { now: now + 1000, storage }
    );
    expect(otherCompany).toBeNull();

    const otherUser = loadFormDraft(
      { userId: 'usr-B', companyId: 1, formKey: 'deca_create' },
      { now: now + 1000, storage }
    );
    expect(otherUser).toBeNull();
  });

  it('descarta automáticamente borradores caducados por TTL y borradores corruptos', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;
    const scope = { userId: 'usr-1', companyId: 5, formKey: 'vehicle_create' };

    saveFormDraft(scope, { matricula: '9999-ZZZ' }, { now, ttlMs: 5000, storage });
    expect(loadFormDraft(scope, { now: now + 6000, storage })).toBeNull();
    expect(storage.getItem(buildDraftKey(scope))).toBeNull();

    storage.setItem(buildDraftKey(scope), '{not-valid-json');
    expect(loadFormDraft(scope, { now, storage })).toBeNull();
    expect(storage.getItem(buildDraftKey(scope))).toBeNull();

    storage.setItem(
      buildDraftKey(scope),
      JSON.stringify({
        version: 1,
        savedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
        userId: 'other-user',
        companyId: '5',
        formKey: 'vehicle_create',
        data: { matricula: 'HACK' },
      })
    );
    expect(loadFormDraft(scope, { now, storage })).toBeNull();
  });

  it('permite limpiar un borrador y purgar borradores expirados o por usuario', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    saveFormDraft({ userId: 'u1', companyId: 1, formKey: 'f1' }, { a: 1 }, { now, ttlMs: 1000, storage });
    saveFormDraft({ userId: 'u1', companyId: 1, formKey: 'f2' }, { a: 2 }, { now, ttlMs: 60_000, storage });
    saveFormDraft({ userId: 'u2', companyId: 2, formKey: 'f1' }, { a: 3 }, { now, ttlMs: 60_000, storage });
    storage.setItem('unrelated_key', 'keep');

    const expiredRemoved = purgeDrafts({ onlyExpired: true, now: now + 5000, storage });
    expect(expiredRemoved).toBe(1);

    clearFormDraft({ userId: 'u1', companyId: 1, formKey: 'f2' }, storage);
    expect(loadFormDraft({ userId: 'u1', companyId: 1, formKey: 'f2' }, { now, storage })).toBeNull();

    const userRemoved = purgeDrafts({ userId: 'u2', storage });
    expect(userRemoved).toBe(1);
    expect(storage.getItem('unrelated_key')).toBe('keep');
  });

  it('devuelve null de forma segura sin storage o sin userId y genera claves idempotentes únicas', () => {
    expect(saveFormDraft({ userId: null, formKey: 'x' }, { a: 1 }, { storage: null })).toBeNull();
    expect(loadFormDraft({ userId: null, formKey: 'x' }, { storage: null })).toBeNull();

    const k1 = generateIdempotencyKey('deca');
    const k2 = generateIdempotencyKey('deca');
    expect(k1.startsWith('deca_')).toBe(true);
    expect(k1).not.toBe(k2);
  });
});
