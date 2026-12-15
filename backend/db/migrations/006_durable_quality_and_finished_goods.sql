-- Durable quality inspection and finished-goods tenant integrity.
-- Existing quality_inspections table already has RLS and tenant_id.

CREATE UNIQUE INDEX IF NOT EXISTS uq_quality_inspections_tenant_id
    ON quality_inspections(tenant_id, id);

CREATE INDEX IF NOT EXISTS idx_quality_inspections_tenant_batch_time
    ON quality_inspections(tenant_id, batch_id, inspected_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_balances_tenant_item_warehouse
    ON inventory_balances(tenant_id, item_id, warehouse_id);

-- Enforce tenant ownership for quality inspection batch references.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_quality_inspections_tenant_batch'
          AND conrelid = 'public.quality_inspections'::regclass
    ) THEN
        ALTER TABLE quality_inspections
            ADD CONSTRAINT fk_quality_inspections_tenant_batch
            FOREIGN KEY (tenant_id, batch_id)
            REFERENCES production_batches(tenant_id, id);
    END IF;
END $$;