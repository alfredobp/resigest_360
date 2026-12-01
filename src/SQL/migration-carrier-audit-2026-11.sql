-- ==============================================================================
-- RESIGEST 360 - MIGRACIÓN AUDITORÍA PERFIL TRANSPORTISTA (2026-11-30)
-- Incidencias cubiertas: TR-03 (Idempotencia), TR-07 (Favoritos de servicio)
-- ==============================================================================
-- Script estrictamente aditivo e idempotente. No modifica ni elimina documentos
-- existentes ni tablas heredadas. Incluye bloque de reversión al final.

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. TR-03 — Idempotencia en deca_documents y carrier_vehicles
-- ------------------------------------------------------------------------------
ALTER TABLE public.deca_documents
    ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_deca_user_idempotency_unique
    ON public.deca_documents (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.carrier_vehicles
    ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carrier_vehicles_user_idempotency_unique
    ON public.carrier_vehicles (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 2. TR-07 — Favoritos de servicios habituales para perfil Transportista
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carrier_service_favorites (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    company_id BIGINT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    nombre VARCHAR(160) NOT NULL,

    -- Cargador contractual / Cliente habitual
    cargador_company_id BIGINT REFERENCES public.companies(id) ON DELETE SET NULL,
    cargador_razon_social VARCHAR(255) NOT NULL,
    cargador_nif VARCHAR(20) NOT NULL,
    cargador_domicilio TEXT NOT NULL,
    cargador_codigo_postal VARCHAR(10),
    cargador_municipio VARCHAR(100),
    cargador_provincia VARCHAR(100),

    -- Instalación de origen (carga)
    origen_direccion TEXT NOT NULL,
    origen_municipio VARCHAR(100) NOT NULL,
    origen_provincia VARCHAR(100) NOT NULL,
    origen_nima VARCHAR(20),

    -- Instalación de destino (entrega)
    destino_company_id BIGINT REFERENCES public.companies(id) ON DELETE SET NULL,
    destino_razon_social VARCHAR(255),
    destino_direccion TEXT NOT NULL,
    destino_municipio VARCHAR(100) NOT NULL,
    destino_provincia VARCHAR(100) NOT NULL,
    destino_nima VARCHAR(20),

    -- Residuo / Mercancía habitual (solo referencias reutilizables, nunca documentos cerrados)
    naturaleza_mercancia TEXT NOT NULL,
    codigo_ler VARCHAR(20),
    descripcion_ler TEXT,
    es_residuo_peligroso BOOLEAN NOT NULL DEFAULT FALSE,
    peso_habitual_kg NUMERIC(12, 3),

    -- Medios de transporte habituales
    vehicle_id BIGINT REFERENCES public.carrier_vehicles(id) ON DELETE SET NULL,
    driver_id BIGINT REFERENCES public.carrier_drivers(id) ON DELETE SET NULL,
    matricula_tractora VARCHAR(20),
    matricula_remolque VARCHAR(20),
    conductor_nombre VARCHAR(150),
    conductor_dni VARCHAR(20),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_carrier_favorites_tenant
    ON public.carrier_service_favorites (user_id, company_id);

ALTER TABLE public.carrier_service_favorites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "carrier_favorites_select_own" ON public.carrier_service_favorites;
CREATE POLICY "carrier_favorites_select_own"
    ON public.carrier_service_favorites FOR SELECT
    USING (
        public.is_admin()
        OR auth.uid() = user_id
        OR EXISTS (
            SELECT 1 FROM public.companies c
            WHERE c.id = carrier_service_favorites.company_id
              AND (
                  c.user_id = auth.uid()
                  OR EXISTS (
                      SELECT 1 FROM public.company_memberships cm
                      WHERE cm.company_id = c.id AND cm.user_id = auth.uid()
                  )
              )
        )
    );

DROP POLICY IF EXISTS "carrier_favorites_insert_own" ON public.carrier_service_favorites;
DROP POLICY IF EXISTS "carrier_favorites_update_own" ON public.carrier_service_favorites;
DROP POLICY IF EXISTS "carrier_favorites_delete_own" ON public.carrier_service_favorites;
DROP POLICY IF EXISTS "carrier_favorites_write_tenant" ON public.carrier_service_favorites;
CREATE POLICY "carrier_favorites_write_tenant"
    ON public.carrier_service_favorites FOR ALL
    USING (
        public.is_admin()
        OR auth.uid() = user_id
        OR EXISTS (
            SELECT 1 FROM public.companies c
            WHERE c.id = carrier_service_favorites.company_id
              AND (
                  c.user_id = auth.uid()
                  OR EXISTS (
                      SELECT 1 FROM public.company_memberships cm
                      WHERE cm.company_id = c.id
                        AND cm.user_id = auth.uid()
                        AND cm.role IN ('owner', 'consultor_admin', 'consultor_operador')
                  )
              )
        )
    )
    WITH CHECK (
        public.is_admin()
        OR auth.uid() = user_id
        OR EXISTS (
            SELECT 1 FROM public.companies c
            WHERE c.id = carrier_service_favorites.company_id
              AND (
                  c.user_id = auth.uid()
                  OR EXISTS (
                      SELECT 1 FROM public.company_memberships cm
                      WHERE cm.company_id = c.id
                        AND cm.user_id = auth.uid()
                        AND cm.role IN ('owner', 'consultor_admin', 'consultor_operador')
                  )
              )
        )
    );

COMMIT;

-- ==============================================================================
-- REVERSIÓN SEGURA (no elimina documentos cerrados):
-- DROP TABLE IF EXISTS public.carrier_service_favorites;
-- DROP INDEX IF EXISTS idx_carrier_vehicles_user_idempotency_unique;
-- DROP INDEX IF EXISTS idx_deca_user_idempotency_unique;
-- ALTER TABLE public.carrier_vehicles DROP COLUMN IF EXISTS idempotency_key;
-- ALTER TABLE public.deca_documents DROP COLUMN IF EXISTS idempotency_key;
-- ==============================================================================
