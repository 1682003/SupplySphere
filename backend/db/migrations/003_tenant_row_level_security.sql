-- Ensure the baseline tenant exists before tenant isolation is enabled.
-- This makes fresh database migrations deterministic and repeatable.
INSERT INTO tenants (tenant_slug, name, status)
VALUES ('supplysphere-demo', 'SupplySphere Demo Tenant', 'active')
ON CONFLICT (tenant_slug)
DO UPDATE SET status = 'active';
DO $$
DECLARE
    demo_tenant UUID;
    table_name TEXT;
    business_tables TEXT[] := ARRAY[
        'suppliers',
        'warehouses',
        'items',
        'purchase_orders',
        'purchase_order_items',
        'goods_receipts',
        'goods_receipt_items',
        'inventory_balances',
        'inventory_ledger',
        'bills_of_materials',
        'bom_components',
        'work_orders',
        'material_reservations',
        'production_batches',
        'quality_inspections'
    ];
BEGIN
    SELECT id INTO demo_tenant
    FROM tenants
    WHERE tenant_slug = 'supplysphere-demo'
    AND status = 'active';

    IF demo_tenant IS NULL THEN
        RAISE EXCEPTION 'Active supplysphere-demo tenant does not exist. Run npm run auth:seed first.';
    END IF;

    FOREACH table_name IN ARRAY business_tables LOOP
        EXECUTE format(
            'ALTER TABLE %I ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id)',
            table_name
        );

        EXECUTE format(
            'UPDATE %I SET tenant_id = $1 WHERE tenant_id IS NULL',
            table_name
        )
        USING demo_tenant;

        EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN tenant_id SET NOT NULL',
            table_name
        );

        EXECUTE format(
            'CREATE INDEX IF NOT EXISTS %I ON %I (tenant_id)',
            'idx_' || table_name || '_tenant',
            table_name
        );

        EXECUTE format(
            'ALTER TABLE %I ENABLE ROW LEVEL SECURITY',
            table_name
        );

        EXECUTE format(
            'ALTER TABLE %I FORCE ROW LEVEL SECURITY',
            table_name
        );

        EXECUTE format(
            'DROP POLICY IF EXISTS tenant_isolation_policy ON %I',
            table_name
        );

        EXECUTE format(
            'CREATE POLICY tenant_isolation_policy ON %I
             USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)
             WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
            table_name
        );
    END LOOP;
END $$;

ALTER TABLE suppliers
    ADD CONSTRAINT suppliers_tenant_id_id_unique UNIQUE (tenant_id, id);

ALTER TABLE warehouses
    ADD CONSTRAINT warehouses_tenant_id_id_unique UNIQUE (tenant_id, id);

ALTER TABLE items
    ADD CONSTRAINT items_tenant_id_id_unique UNIQUE (tenant_id, id);

ALTER TABLE purchase_orders
    ADD CONSTRAINT purchase_orders_tenant_id_id_unique UNIQUE (tenant_id, id);

ALTER TABLE goods_receipts
    ADD CONSTRAINT goods_receipts_tenant_id_id_unique UNIQUE (tenant_id, id);

ALTER TABLE bills_of_materials
    ADD CONSTRAINT bills_of_materials_tenant_id_id_unique UNIQUE (tenant_id, id);

ALTER TABLE work_orders
    ADD CONSTRAINT work_orders_tenant_id_id_unique UNIQUE (tenant_id, id);

ALTER TABLE production_batches
    ADD CONSTRAINT production_batches_tenant_id_id_unique UNIQUE (tenant_id, id);