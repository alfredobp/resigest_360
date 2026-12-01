'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearFormDraft,
  loadFormDraft,
  purgeDrafts,
  saveFormDraft,
  type DraftScope,
} from '@/lib/draftStorage';

export interface UseFormDraftOptions<T> {
  userId?: string | null;
  companyId?: number | string | null;
  formKey: string;
  enabled?: boolean;
  value: T;
  isDirty: boolean;
  onRestore: (draftData: T) => void;
  debounceMs?: number;
}

export interface UseFormDraftReturn {
  hasRestoredDraft: boolean;
  restoredAt: string | null;
  lastSavedAt: string | null;
  discardDraft: () => void;
  clearDraft: () => void;
}

/**
 * Hook reutilizable para persistir y restaurar borradores de formularios interrumpidos
 * con aislamiento por usuario y empresa, caducidad TTL y aviso `beforeunload` (TR-03).
 */
export function useFormDraft<T>({
  userId,
  companyId,
  formKey,
  enabled = true,
  value,
  isDirty,
  onRestore,
  debounceMs = 350,
}: UseFormDraftOptions<T>): UseFormDraftReturn {
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const onRestoreRef = useRef(onRestore);
  useEffect(() => {
    onRestoreRef.current = onRestore;
  }, [onRestore]);

  const hydratedScopeRef = useRef<string | null>(null);
  const scopeKey = `${userId ?? ''}:${companyId ?? ''}:${formKey}:${enabled ? '1' : '0'}`;

  // Restaurar borrador al abrir/activar el formulario o cambiar de empresa
  useEffect(() => {
    if (!enabled || !userId) {
      hydratedScopeRef.current = null;
      setHasRestoredDraft(false);
      setRestoredAt(null);
      return;
    }

    if (hydratedScopeRef.current === scopeKey) return;
    hydratedScopeRef.current = scopeKey;

    purgeDrafts({ onlyExpired: true });
    const scope: DraftScope = { userId, companyId, formKey };
    const existing = loadFormDraft<T>(scope);
    if (existing) {
      onRestoreRef.current(existing.data);
      setHasRestoredDraft(true);
      setRestoredAt(existing.savedAt);
      setLastSavedAt(existing.savedAt);
    } else {
      setHasRestoredDraft(false);
      setRestoredAt(null);
    }
  }, [enabled, userId, companyId, formKey, scopeKey]);

  // Autoguardado con debounce cuando el usuario modifica el formulario
  useEffect(() => {
    if (!enabled || !userId || !isDirty) return;
    const scope: DraftScope = { userId, companyId, formKey };
    const timer = window.setTimeout(() => {
      const saved = saveFormDraft(scope, value);
      if (saved) {
        setLastSavedAt(saved.savedAt);
      }
    }, debounceMs);

    return () => window.clearTimeout(timer);
  }, [enabled, userId, companyId, formKey, isDirty, value, debounceMs]);

  // Aviso nativo al recargar/cerrar pestaña con cambios sin confirmar
  useEffect(() => {
    if (!enabled || !isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [enabled, isDirty]);

  const clearDraft = useCallback(() => {
    if (userId) {
      clearFormDraft({ userId, companyId, formKey });
    }
    setHasRestoredDraft(false);
    setRestoredAt(null);
    setLastSavedAt(null);
  }, [userId, companyId, formKey]);

  const discardDraft = useCallback(() => {
    clearDraft();
  }, [clearDraft]);

  return {
    hasRestoredDraft,
    restoredAt,
    lastSavedAt,
    discardDraft,
    clearDraft,
  };
}
