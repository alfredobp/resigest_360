-- ==============================================================================
-- RESIGEST 360 - FASE 2A: FACTURACIÓN Y COBROS PARA TRANSPORTISTAS
-- Referencias: Anexo facturación y cobro (30/11/2026), RD 1619/2012,
-- Ley 15/2009 art. 41, Art. 30 Código de Comercio (conservación >= 6 años).
-- ==============================================================================
-- Script estrictamente aditivo e idempotente con aislamiento multi-tenant (RLS),
-- bloqueo anti-doble-facturación por servicio e idempotencia en creación.

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Tarifas por cliente pagador (viaje, hora, km o tonelada)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carrier_tariffs (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    company_id BIGINT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    payer_company_id BIGINT REFERENCES public.companies(id) ON DELETE SET NULL,
    payer_name VARCHAR(255) NOT NULL,
    payer_nif VARCHAR(25) NOT NULL,
    payer_address TEXT,
    payer_email VARCHAR(255),
    name VARCHAR(160) NOT NULL,
    unit VARCHAR(20) NOT NULL CHECK (unit IN ('viaje', 'hora', 'km', 'tonelada')),
    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 21.00 CHECK (vat_rate >= 0 AND vat_rate <= 100),
    payment_terms_days INTEGER NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0 AND payment_terms_days <= 60),
    valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
    valid_to DATE,
    notes TEXT,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT carrier_tariffs_valid_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
);

CREATE INDEX IF NOT EXISTS idx_carrier_tariffs_tenant
    ON public.carrier_tariffs (company_id, active);

-- ------------------------------------------------------------------------------
-- 2. Facturas de transporte (borradores, emitidas y rectificativas trazables)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carrier_invoices (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    company_id BIGINT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    series VARCHAR(10) NOT NULL DEFAULT 'F',
    invoice_number VARCHAR(50) NOT NULL,
    invoice_type VARCHAR(30) NOT NULL DEFAULT 'individual'
        CHECK (invoice_type IN ('individual', 'recapitulativa_mensual', 'rectificativa')),
    invoice_status VARCHAR(25) NOT NULL DEFAULT 'borrador'
        CHECK (invoice_status IN ('borrador', 'emitida', 'rectificada', 'anulada')),
    collection_status VARCHAR(25) NOT NULL DEFAULT 'sin_facturar'
        CHECK (collection_status IN ('sin_facturar', 'pendiente', 'parcial', 'cobrada', 'vencida', 'devuelta')),
    issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
    due_date DATE NOT NULL,
    period_month VARCHAR(7),
    issuer_name VARCHAR(255) NOT NULL,
    issuer_nif VARCHAR(25) NOT NULL,
    issuer_address TEXT,
    payer_company_id BIGINT REFERENCES public.companies(id) ON DELETE SET NULL,
    payer_name VARCHAR(255) NOT NULL,
    payer_nif VARCHAR(25) NOT NULL,
    payer_address TEXT,
    taxable_base NUMERIC(12, 2) NOT NULL DEFAULT 0,
    vat_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    pending_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    rectifies_invoice_id BIGINT REFERENCES public.carrier_invoices(id) ON DELETE RESTRICT,
    rectifies_invoice_number VARCHAR(50),
    rectification_reason TEXT,
    external_provider VARCHAR(30),
    external_invoice_id VARCHAR(120),
    external_sync_status VARCHAR(20) NOT NULL DEFAULT 'no_enviada'
        CHECK (external_sync_status IN ('no_enviada', 'pendiente', 'enviada', 'error', 'rechazada')),
    external_sync_error TEXT,
    is_test_mode BOOLEAN NOT NULL DEFAULT TRUE,
    human_reviewed_by TEXT,
    human_reviewed_at TIMESTAMPTZ,
    idempotency_key TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT carrier_invoices_company_number_unique UNIQUE (company_id, invoice_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_carrier_invoices_idempotency
    ON public.carrier_invoices (company_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_carrier_invoices_tenant_status
    ON public.carrier_invoices (company_id, invoice_status, collection_status, issue_date DESC);

-- ------------------------------------------------------------------------------
-- 3. Valoración de servicios de transporte (enlace 1:1 anti-doble-facturación)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carrier_service_billings (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    company_id BIGINT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    service_type VARCHAR(10) NOT NULL CHECK (service_type IN ('deca', 'di')),
    service_id BIGINT NOT NULL,
    service_reference VARCHAR(80) NOT NULL,
    service_date DATE NOT NULL,
    transport_status VARCHAR(25) NOT NULL DEFAULT 'entregado',
    document_status VARCHAR(25) NOT NULL DEFAULT 'deca_finalizado',
    billing_status VARCHAR(25) NOT NULL DEFAULT 'lista_para_facturar'
        CHECK (billing_status IN ('pendiente_valorar', 'lista_para_facturar', 'en_borrador', 'facturada')),
    payer_company_id BIGINT REFERENCES public.companies(id) ON DELETE SET NULL,
    payer_name VARCHAR(255) NOT NULL,
    payer_nif VARCHAR(25) NOT NULL,
    payer_address TEXT,
    tariff_id BIGINT REFERENCES public.carrier_tariffs(id) ON DELETE SET NULL,
    concepts JSONB NOT NULL DEFAULT '[]'::jsonb,
    taxable_base NUMERIC(12, 2) NOT NULL DEFAULT 0,
    vat_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    payment_terms_days INTEGER NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0 AND payment_terms_days <= 60),
    active_invoice_id BIGINT REFERENCES public.carrier_invoices(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT carrier_service_billings_unique_service UNIQUE (company_id, service_type, service_id)
);

CREATE INDEX IF NOT EXISTS idx_carrier_service_billings_tenant
    ON public.carrier_service_billings (company_id, billing_status, service_date DESC);

-- ------------------------------------------------------------------------------
-- 4. Líneas de factura (conciliación explícita servicio <-> factura)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carrier_invoice_lines (
    id BIGSERIAL PRIMARY KEY,
    invoice_id BIGINT NOT NULL REFERENCES public.carrier_invoices(id) ON DELETE CASCADE,
    company_id BIGINT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    service_billing_id BIGINT REFERENCES public.carrier_service_billings(id) ON DELETE SET NULL,
    service_type VARCHAR(10),
    service_id BIGINT,
    service_reference VARCHAR(80),
    category VARCHAR(30) NOT NULL DEFAULT 'servicio_base',
    description TEXT NOT NULL,
    quantity NUMERIC(12, 3) NOT NULL DEFAULT 1,
    unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
    vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 21,
    taxable_base NUMERIC(12, 2) NOT NULL DEFAULT 0,
    vat_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    line_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_carrier_invoice_lines_invoice
    ON public.carrier_invoice_lines (invoice_id);

-- ------------------------------------------------------------------------------
-- 5. Libro inmutable de cobros, devoluciones y ajustes trazables
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carrier_invoice_payments (
    id BIGSERIAL PRIMARY KEY,
    invoice_id BIGINT NOT NULL REFERENCES public.carrier_invoices(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    company_id BIGINT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    entry_type VARCHAR(20) NOT NULL CHECK (entry_type IN ('cobro', 'devolucion', 'ajuste')),
    payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    method VARCHAR(30) NOT NULL DEFAULT 'transferencia',
    reference VARCHAR(120),
    evidence_note TEXT,
    is_test_mode BOOLEAN NOT NULL DEFAULT TRUE,
    created_by_email VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_carrier_invoice_payments_invoice
    ON public.carrier_invoice_payments (invoice_id, payment_date DESC);

-- ------------------------------------------------------------------------------
-- 6. Row Level Security (RLS) — Aislamiento estricto entre empresas
-- ------------------------------------------------------------------------------
ALTER TABLE public.carrier_tariffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carrier_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carrier_service_billings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carrier_invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carrier_invoice_payments ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'carrier_tariffs',
        'carrier_invoices',
        'carrier_service_billings',
        'carrier_invoice_lines',
        'carrier_invoice_payments'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "%s_tenant_select" ON public.%I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY "%s_tenant_select" ON public.%I FOR SELECT USING (
                public.is_admin()
                OR EXISTS (
                    SELECT 1 FROM public.companies c
                    WHERE c.id = %I.company_id
                      AND (
                          c.user_id = auth.uid()
                          OR EXISTS (
                              SELECT 1 FROM public.company_memberships cm
                              WHERE cm.company_id = c.id AND cm.user_id = auth.uid()
                          )
                      )
                )
            )',
            tbl, tbl, tbl
        );

        EXECUTE format('DROP POLICY IF EXISTS "%s_tenant_write" ON public.%I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY "%s_tenant_write" ON public.%I FOR ALL USING (
                public.is_admin()
                OR EXISTS (
                    SELECT 1 FROM public.companies c
                    WHERE c.id = %I.company_id
                      AND (
                          c.user_id = auth.uid()
                          OR EXISTS (
                              SELECT 1 FROM public.company_memberships cm
                              WHERE cm.company_id = c.id
                                AND cm.user_id = auth.uid()
                                AND cm.role IN (''owner'', ''consultor_admin'', ''consultor_operador'')
                          )
                      )
                )
            ) WITH CHECK (
                public.is_admin()
                OR EXISTS (
                    SELECT 1 FROM public.companies c
                    WHERE c.id = %I.company_id
                      AND (
                          c.user_id = auth.uid()
                          OR EXISTS (
                              SELECT 1 FROM public.company_memberships cm
                              WHERE cm.company_id = c.id
                                AND cm.user_id = auth.uid()
                                AND cm.role IN (''owner'', ''consultor_admin'', ''consultor_operador'')
                          )
                      )
                )
            )',
            tbl, tbl, tbl, tbl
        );
    END LOOP;
END $$;

COMMIT;

-- ==============================================================================
-- REVERSIÓN SEGURA (no ejecutar si ya existen facturas emitidas por Art. 30 CCom):
-- DROP TABLE IF EXISTS public.carrier_invoice_payments;
-- DROP TABLE IF EXISTS public.carrier_invoice_lines;
-- DROP TABLE IF EXISTS public.carrier_service_billings;
-- DROP TABLE IF EXISTS public.carrier_invoices;
-- DROP TABLE IF EXISTS public.carrier_tariffs;
-- ==============================================================================
