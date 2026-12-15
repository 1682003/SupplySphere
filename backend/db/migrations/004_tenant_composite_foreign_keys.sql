CREATE UNIQUE INDEX IF NOT EXISTS uq_suppliers_tenant_id
    ON suppliers(tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_warehouses_tenant_id
    ON warehouses(tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_items_tenant_id
    ON items(tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_purchase_orders_tenant_id
    ON purchase_orders(tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_goods_receipts_tenant_id
    ON goods_receipts(tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_boms_tenant_id
    ON bills_of_materials(tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_work_orders_tenant_id
    ON work_orders(tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_batches_tenant_id
    ON production_batches(tenant_id, id);

DO $$
DECLARE
    fk RECORD;
BEGIN
    FOR fk IN
        SELECT *
        FROM (VALUES
            ('purchase_orders','supplier_id','suppliers','fk_po_tenant_supplier'),
            ('purchase_order_items','purchase_order_id','purchase_orders','fk_poi_tenant_po'),
            ('purchase_order_items','item_id','items','fk_poi_tenant_item'),
            ('goods_receipts','purchase_order_id','purchase_orders','fk_receipt_tenant_po'),
            ('goods_receipts','warehouse_id','warehouses','fk_receipt_tenant_warehouse'),
            ('goods_receipt_items','goods_receipt_id','goods_receipts','fk_gri_tenant_receipt'),
            ('goods_receipt_items','item_id','items','fk_gri_tenant_item'),
            ('inventory_balances','warehouse_id','warehouses','fk_inventory_tenant_warehouse'),
            ('inventory_balances','item_id','items','fk_inventory_tenant_item'),
            ('inventory_ledger','warehouse_id','warehouses','fk_ledger_tenant_warehouse'),
            ('inventory_ledger','item_id','items','fk_ledger_tenant_item'),
            ('bom_components','bom_id','bills_of_materials','fk_bomcomp_tenant_bom'),
            ('bom_components','component_item_id','items','fk_bomcomp_tenant_item'),
            ('work_orders','bom_id','bills_of_materials','fk_workorder_tenant_bom'),
            ('material_reservations','work_order_id','work_orders','fk_reservation_tenant_workorder'),
            ('material_reservations','warehouse_id','warehouses','fk_reservation_tenant_warehouse'),
            ('material_reservations','item_id','items','fk_reservation_tenant_item'),
            ('production_batches','work_order_id','work_orders','fk_batch_tenant_workorder'),
            ('quality_inspections','batch_id','production_batches','fk_quality_tenant_batch')
        ) AS relations(child_table, child_column, parent_table, constraint_name)
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conname = fk.constraint_name
        ) THEN
            EXECUTE format(
                'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (tenant_id, %I) REFERENCES %I (tenant_id, id)',
                fk.child_table,
                fk.constraint_name,
                fk.child_column,
                fk.parent_table
            );
        END IF;
    END LOOP;
END $$;