-- ==============================================================================
-- RESIGEST 360 - PARCHE RLS ADMIN DELEGADO Y MEMBRESÍAS (TRANSPORTISTA)
-- Añade soporte de public.is_admin() y membresías completas en:
--   - carrier_service_favorites
--   - carrier_tariffs, carrier_invoices, carrier_service_billings,
--     carrier_invoice_lines, carrier_invoice_payments
-- Script estrictamente aditivo e idempotente.
-- ==============================================================================

BEGIN;

-- 1. carrier_service_favorites (titular, miembro autorizado o admin delegado)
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

-- 2. Tablas de Facturación y Cobros de Transporte (añadir public.is_admin())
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
