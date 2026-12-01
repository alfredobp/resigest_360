// ==============================================================================
// RESIGEST 360 - ALMACENAMIENTO AISLADO DE BORRADORES LOCALES (TR-03)
// Aislamiento estricto por userId + companyId + formKey, caducidad (TTL) y
// exclusión de credenciales, tokens o firmas antes de serializar.
// ==============================================================================

export const DRAFT_STORAGE_PREFIX = 'resigest:draft:v1:';
export const DEFAULT_DRAFT_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas

const SENSITIVE_KEY_PATTERNS = [
  /password/i,
  /secret/i,
  /api[_-]?key/i,
  /access[_-]?token/i,
  /refresh[_-]?token/i,
  /^token$/i,
  /pin_acceso/i,
  /firma_.*url/i,
  /certificate/i,
];

export interface DraftScope {
  userId?: string | null;
  companyId?: number | string | null;
  formKey: string;
}

export interface StoredDraftEnvelope<T> {
  version: 1;
  savedAt: string;
  expiresAt: string;
  userId: string;
  companyId: string;
  formKey: string;
  data: T;
}

export interface DraftStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

function getDefaultStorage(): DraftStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function normalizeScopePart(value?: string | number | null, fallback = 'anon'): string {
  if (value === undefined || value === null) return fallback;
  const cleaned = String(value).trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned || fallback;
}

/**
 * Construye la clave de almacenamiento estrictamente aislada por usuario y empresa.
 */
export function buildDraftKey(scope: DraftScope): string {
  const userPart = normalizeScopePart(scope.userId, 'anon');
  const companyPart = normalizeScopePart(scope.companyId, 'default');
  const formPart = normalizeScopePart(scope.formKey, 'form');
  return `${DRAFT_STORAGE_PREFIX}${userPart}:${companyPart}:${formPart}`;
}

/**
 * Elimina recursivamente campos sensibles (contraseñas, API keys, PINs, tokens)
 * antes de persistir cualquier borrador en almacenamiento local.
 */
export function stripSensitiveDraftFields<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveDraftFields(item)) as unknown as T;
  }
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERNS.some((rx) => rx.test(k))) {
      continue;
    }
    result[k] = stripSensitiveDraftFields(v);
  }
  return result as T;
}

/**
 * Guarda un borrador con TTL y sanitización automática.
 */
export function saveFormDraft<T>(
  scope: DraftScope,
  data: T,
  options?: {
    ttlMs?: number;
    now?: number;
    storage?: DraftStorageLike | null;
  }
): StoredDraftEnvelope<T> | null {
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  if (!storage || !scope.userId) return null;

  const nowMs = options?.now ?? Date.now();
  const ttlMs = options?.ttlMs ?? DEFAULT_DRAFT_TTL_MS;
  const sanitized = stripSensitiveDraftFields(data);

  const envelope: StoredDraftEnvelope<T> = {
    version: 1,
    savedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + ttlMs).toISOString(),
    userId: normalizeScopePart(scope.userId),
    companyId: normalizeScopePart(scope.companyId, 'default'),
    formKey: normalizeScopePart(scope.formKey, 'form'),
    data: sanitized,
  };

  try {
    storage.setItem(buildDraftKey(scope), JSON.stringify(envelope));
    return envelope;
  } catch {
    return null;
  }
}

/**
 * Recupera un borrador si pertenece exactamente al usuario y empresa indicados y no ha caducado.
 */
export function loadFormDraft<T>(
  scope: DraftScope,
  options?: {
    now?: number;
    storage?: DraftStorageLike | null;
  }
): StoredDraftEnvelope<T> | null {
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  if (!storage || !scope.userId) return null;

  const key = buildDraftKey(scope);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraftEnvelope<T>;
    if (!parsed || parsed.version !== 1 || !parsed.expiresAt || !parsed.data) {
      storage.removeItem(key);
      return null;
    }

    const expectedUser = normalizeScopePart(scope.userId);
    const expectedCompany = normalizeScopePart(scope.companyId, 'default');
    if (parsed.userId !== expectedUser || parsed.companyId !== expectedCompany) {
      return null;
    }

    const nowMs = options?.now ?? Date.now();
    const expiresMs = new Date(parsed.expiresAt).getTime();
    if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
      storage.removeItem(key);
      return null;
    }

    return parsed;
  } catch {
    storage.removeItem(key);
    return null;
  }
}

/**
 * Elimina un borrador concreto (al confirmar guardado en servidor o al descartar).
 */
export function clearFormDraft(
  scope: DraftScope,
  storageOverride?: DraftStorageLike | null
): void {
  const storage = storageOverride !== undefined ? storageOverride : getDefaultStorage();
  if (!storage || !scope.userId) return;
  try {
    storage.removeItem(buildDraftKey(scope));
  } catch {
    // ignorar en entornos restringidos
  }
}

/**
 * Purga todos los borradores caducados o pertenecientes a un usuario (ej. al cerrar sesión).
 */
export function purgeDrafts(options?: {
  userId?: string | null;
  onlyExpired?: boolean;
  now?: number;
  storage?: DraftStorageLike | null;
}): number {
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  if (!storage) return 0;

  const nowMs = options?.now ?? Date.now();
  const targetUser = options?.userId ? normalizeScopePart(options.userId) : null;
  const keysToRemove: string[] = [];

  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (!k || !k.startsWith(DRAFT_STORAGE_PREFIX)) continue;

    if (options?.onlyExpired) {
      try {
        const raw = storage.getItem(k);
        const parsed = raw ? (JSON.parse(raw) as StoredDraftEnvelope<unknown>) : null;
        const exp = parsed?.expiresAt ? new Date(parsed.expiresAt).getTime() : 0;
        if (!parsed || Number.isNaN(exp) || exp <= nowMs) {
          keysToRemove.push(k);
        }
      } catch {
        keysToRemove.push(k);
      }
      continue;
    }

    if (!targetUser || k.startsWith(`${DRAFT_STORAGE_PREFIX}${targetUser}:`)) {
      keysToRemove.push(k);
    }
  }

  for (const k of keysToRemove) {
    try {
      storage.removeItem(k);
    } catch {
      // ignore
    }
  }

  return keysToRemove.length;
}

/**
 * Genera una clave de idempotencia única por sesión de envío (TR-03).
 */
export function generateIdempotencyKey(prefix = 'op'): string {
  const safePrefix = normalizeScopePart(prefix, 'op');
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return `${safePrefix}_${globalThis.crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `${safePrefix}_${Date.now()}_${rand}`;
}
