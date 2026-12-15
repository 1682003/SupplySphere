CREATE TABLE IF NOT EXISTS manufacturing_execution_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    idempotency_key VARCHAR(120) NOT NULL,
    operation_type VARCHAR(40) NOT NULL,
    payload_hash CHAR(64) NOT NULL,
    response JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS production_batch_inputs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    batch_id UUID NOT NULL REFERENCES production_batches(id),
    reservation_id UUID NOT NULL REFERENCES material_reservations(id),
    item_id UUID NOT NULL REFERENCES items(id),
    warehouse_id UUID NOT NULL REFERENCES warehouses(id),
    quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, batch_id, reservation_id)
);

ALTER TABLE manufacturing_execution_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE manufacturing_execution_requests FORCE ROW LEVEL SECURITY;

ALTER TABLE production_batch_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_batch_inputs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy ON manufacturing_execution_requests;
CREATE POLICY tenant_isolation_policy ON manufacturing_execution_requests
USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_policy ON production_batch_inputs;
CREATE POLICY tenant_isolation_policy ON production_batch_inputs
USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE INDEX IF NOT EXISTS idx_batch_inputs_tenant_batch
ON production_batch_inputs(tenant_id, batch_id);

CREATE INDEX IF NOT EXISTS idx_execution_requests_tenant_created
ON manufacturing_execution_requests(tenant_id, created_at DESC);
-- Tenant-aware parent key for material reservations.
CREATE UNIQUE INDEX IF NOT EXISTS uq_material_reservations_tenant_id
    ON material_reservations(tenant_id, id);

-- Prevent cross-tenant manufacturing traceability references.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_batch_inputs_tenant_batch'
          AND conrelid = 'public.production_batch_inputs'::regclass
    ) THEN
        ALTER TABLE production_batch_inputs
            ADD CONSTRAINT fk_batch_inputs_tenant_batch
            FOREIGN KEY (tenant_id, batch_id)
            REFERENCES production_batches(tenant_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_batch_inputs_tenant_reservation'
          AND conrelid = 'public.production_batch_inputs'::regclass
    ) THEN
        ALTER TABLE production_batch_inputs
            ADD CONSTRAINT fk_batch_inputs_tenant_reservation
            FOREIGN KEY (tenant_id, reservation_id)
            REFERENCES material_reservations(tenant_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_batch_inputs_tenant_item'
          AND conrelid = 'public.production_batch_inputs'::regclass
    ) THEN
        ALTER TABLE production_batch_inputs
            ADD CONSTRAINT fk_batch_inputs_tenant_item
            FOREIGN KEY (tenant_id, item_id)
            REFERENCES items(tenant_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_batch_inputs_tenant_warehouse'
          AND conrelid = 'public.production_batch_inputs'::regclass
    ) THEN
        ALTER TABLE production_batch_inputs
            ADD CONSTRAINT fk_batch_inputs_tenant_warehouse
            FOREIGN KEY (tenant_id, warehouse_id)
            REFERENCES warehouses(tenant_id, id);
    END IF;
END $$;
