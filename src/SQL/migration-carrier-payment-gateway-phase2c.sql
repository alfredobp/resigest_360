-- ==============================================================================
-- RESIGEST 360 - FASE 2C: PASARELA DE PAGO DE PRUEBA Y CONCILIACIÓN (SIN CUSTODIA)
-- Referencias: Anexo facturación y cobro (30/11/2026) [F8 PSD2 / Banco de España,
-- PCI-DSS cero tarjetas almacenadas, Comprobaciones #5, #6 y #7 en Modo Prueba].
-- ==============================================================================
-- Script estrictamente aditivo e idempotente con aislamiento multi-tenant (RLS),
-- soporte de cuenta conectada del transportista (stripe_account_id), enlaces de
-- pago alojados (Stripe Test o Sandbox Simulado) e idempotencia por evento externo.

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Cuenta conectada del transportista para liquidación directa (sin custodia)
-- ------------------------------------------------------------------------------
ALTER TABLE public.companies
    ADD COLUMN IF NOT EXISTS stripe_account_id VARCHAR(80);

-- ------------------------------------------------------------------------------
-- 2. Idempotencia de webhooks/eventos de pasarela en carrier_invoice_payments
-- ------------------------------------------------------------------------------
ALTER TABLE public.carrier_invoice_payments
    ADD COLUMN IF NOT EXISTS external_event_id VARCHAR(140);

CREATE UNIQUE INDEX IF NOT EXISTS idx_carrier_invoice_payments_external_event
    ON public.carrier_invoice_payments (company_id, external_event_id)
    WHERE external_event_id IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 3. Enlaces de cobro alojados (Stripe Checkout Test / Sandbox Simulado)
--    Prohibido almacenar PAN/CVV/IBAN completos: solo referencias y estados.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carrier_payment_links (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    company_id BIGINT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    invoice_id BIGINT NOT NULL REFERENCES public.carrier_invoices(id) ON DELETE CASCADE,
    token VARCHAR(80) NOT NULL UNIQUE,
    provider VARCHAR(25) NOT NULL DEFAULT 'sandbox_simulado'
        CHECK (provider IN ('stripe_test', 'sandbox_simulado')),
    provider_session_id VARCHAR(140),
    provider_account_id VARCHAR(80),
    checkout_url TEXT NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'EUR',
    status VARCHAR(25) NOT NULL DEFAULT 'activo'
        CHECK (status IN ('activo', 'completado', 'fallido', 'expirado', 'reembolsado', 'cancelado')),
    is_test_mode BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_test_mode = TRUE),
    expires_at TIMESTAMPTZ,
    last_error TEXT,
    idempotency_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_carrier_payment_links_idempotency
    ON public.carrier_payment_links (company_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_carrier_payment_links_invoice
    ON public.carrier_payment_links (company_id, invoice_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 4. Row Level Security (RLS) — Aislamiento multi-tenant + soporte admin delegado
-- ------------------------------------------------------------------------------
ALTER TABLE public.carrier_payment_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "carrier_payment_links_tenant_select" ON public.carrier_payment_links;
CREATE POLICY "carrier_payment_links_tenant_select" ON public.carrier_payment_links
    FOR SELECT USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.companies c
            WHERE c.id = carrier_payment_links.company_id
              AND (
                  c.user_id = auth.uid()
                  OR EXISTS (
                      SELECT 1 FROM public.company_memberships cm
                      WHERE cm.company_id = c.id AND cm.user_id = auth.uid()
                  )
              )
        )
    );

DROP POLICY IF EXISTS "carrier_payment_links_tenant_write" ON public.carrier_payment_links;
CREATE POLICY "carrier_payment_links_tenant_write" ON public.carrier_payment_links
    FOR ALL USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.companies c
            WHERE c.id = carrier_payment_links.company_id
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
    ) WITH CHECK (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.companies c
            WHERE c.id = carrier_payment_links.company_id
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
