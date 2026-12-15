const assert = require("node:assert/strict");
const pool = require("../src/db/pool");

const results = [];

async function check(name, operation) {
  try {
    await operation();
    results.push({ name, status: "PASS", details: "Passed" });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    results.push({
      name,
      status: "FAIL",
      details: error.message
    });
    console.error(`[FAIL] ${name}: ${error.message}`);
  }
}

async function expectDatabaseError(client, name, sql, values, pattern) {
  const savepoint = `sp_${name.replace(/[^a-z0-9_]/gi, "_")}`;

  await client.query(`SAVEPOINT ${savepoint}`);

  let caught = null;

  try {
    await client.query(sql, values);
  } catch (error) {
    caught = error;
  }

  await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
  await client.query(`RELEASE SAVEPOINT ${savepoint}`);

  assert.ok(caught, `${name}: expected database operation to fail`);

  assert.match(
    `${caught.message} ${caught.constraint || ""} ${caught.code || ""}`,
    pattern,
    `${name}: unexpected database error`
  );
}

async function main() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const requiredTables = [
      "suppliers",
      "warehouses",
      "items",
      "purchase_orders",
      "purchase_order_items",
      "goods_receipts",
      "goods_receipt_items",
      "inventory_balances",
      "inventory_ledger",
      "bills_of_materials",
      "bom_components",
      "work_orders",
      "material_reservations",
      "production_batches",
      "quality_inspections",
      "schema_migrations"
    ];

    let tableNames = new Set();

    await check("Required database tables", async () => {
      const result = await client.query(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_type = 'BASE TABLE'
      `);

      tableNames = new Set(result.rows.map(row => row.table_name));

      const missing = requiredTables.filter(name => !tableNames.has(name));

      assert.deepEqual(missing, [], `Missing tables: ${missing.join(", ")}`);
    });

    let supplierId;
    let warehouseId;
    let itemId;
    let secondItemId;
    let ledgerId;

    await check("Supplier insertion", async () => {
      const result = await client.query(
        `INSERT INTO suppliers(supplier_code, name)
         VALUES ($1, $2) RETURNING id`,
        ["VERIFY-SUP-001", "Verification Supplier"]
      );

      supplierId = result.rows[0].id;
      assert.ok(supplierId);
    });

    await check("Warehouse insertion", async () => {
      const result = await client.query(
        `INSERT INTO warehouses(warehouse_code, name)
         VALUES ($1, $2) RETURNING id`,
        ["VERIFY-WH-001", "Verification Warehouse"]
      );

      warehouseId = result.rows[0].id;
      assert.ok(warehouseId);
    });

    await check("Item insertion", async () => {
      const result = await client.query(
        `INSERT INTO items(sku, name)
         VALUES ($1, $2) RETURNING id`,
        ["VERIFY-SKU-001", "Verification Raw Material"]
      );

      itemId = result.rows[0].id;
      assert.ok(itemId);
    });

    await check("Second item insertion", async () => {
      const result = await client.query(
        `INSERT INTO items(sku, name)
         VALUES ($1, $2) RETURNING id`,
        ["VERIFY-SKU-002", "Constraint Verification Material"]
      );

      secondItemId = result.rows[0].id;
      assert.ok(secondItemId);
    });

    if (warehouseId && itemId) {
      await check("Valid inventory balance", async () => {
        await client.query(
          `INSERT INTO inventory_balances
           (warehouse_id, item_id, on_hand, reserved)
           VALUES ($1, $2, 100, 20)`,
          [warehouseId, itemId]
        );

        const result = await client.query(
          `SELECT on_hand, reserved
           FROM inventory_balances
           WHERE warehouse_id = $1 AND item_id = $2`,
          [warehouseId, itemId]
        );

        assert.equal(Number(result.rows[0].on_hand), 100);
        assert.equal(Number(result.rows[0].reserved), 20);
      });

      await check("Inventory unique constraint", async () => {
        await expectDatabaseError(
          client,
          "duplicate_inventory",
          `INSERT INTO inventory_balances
           (warehouse_id, item_id, on_hand, reserved)
           VALUES ($1, $2, 100, 20)`,
          [warehouseId, itemId],
          /duplicate key|unique constraint|23505/i
        );
      });
    }

    if (warehouseId && secondItemId) {
      await check("Reserved quantity cannot exceed on-hand quantity", async () => {
        await expectDatabaseError(
          client,
          "invalid_inventory",
          `INSERT INTO inventory_balances
           (warehouse_id, item_id, on_hand, reserved)
           VALUES ($1, $2, 5, 10)`,
          [warehouseId, secondItemId],
          /check constraint|23514/i
        );
      });
    }

    if (warehouseId && itemId) {
      await check("Inventory ledger insertion", async () => {
        const result = await client.query(
          `INSERT INTO inventory_ledger
           (warehouse_id, item_id, transaction_type, quantity_delta, idempotency_key)
           VALUES ($1, $2, 'receipt', 100, $3)
           RETURNING id`,
          [warehouseId, itemId, "VERIFY-IDEMPOTENCY-001"]
        );

        ledgerId = result.rows[0].id;
        assert.ok(ledgerId);
      });

      await check("Inventory ledger append-only protection", async () => {
        await expectDatabaseError(
          client,
          "ledger_update",
          "UPDATE inventory_ledger SET quantity_delta = 200 WHERE id = $1",
          [ledgerId],
          /append-only/i
        );
      });

      await check("Inventory ledger duplicate idempotency key", async () => {
        await expectDatabaseError(
          client,
          "duplicate_idempotency",
          `INSERT INTO inventory_ledger
           (warehouse_id, item_id, transaction_type, quantity_delta, idempotency_key)
           VALUES ($1, $2, 'receipt', 10, $3)`,
          [warehouseId, itemId, "VERIFY-IDEMPOTENCY-001"],
          /duplicate key|unique constraint|23505/i
        );
      });
    }

    await check("Purchase order foreign key protection", async () => {
      await expectDatabaseError(
        client,
        "invalid_supplier",
        `INSERT INTO purchase_orders(po_number, supplier_id)
         VALUES ($1, $2)`,
        [
          "VERIFY-PO-001",
          "00000000-0000-0000-0000-000000000000"
        ],
        /foreign key|23503/i
      );
    });

    await check("Migration registry", async () => {
      const result = await client.query(
        "SELECT version FROM schema_migrations ORDER BY version"
      );

      assert.ok(
        result.rows.some(row => row.version === "001_initial_supply_chain_schema.sql"),
        "Initial migration not recorded"
      );
    });

    await client.query("ROLLBACK");
    console.log("[PASS] Verification transaction rolled back.");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Rollback error:", rollbackError.message);
    }

    results.push({
      name: "Verifier runtime",
      status: "FAIL",
      details: error.message
    });

    console.error("Verifier runtime error:", error.stack || error.message);
  } finally {
    client.release();
    await pool.end();
  }

  console.log("\n========== DATABASE VERIFICATION SUMMARY ==========");

  for (const result of results) {
    console.log(
      `${result.status.padEnd(5)} | ${result.name} | ${result.details}`
    );
  }

  const passed = results.filter(result => result.status === "PASS").length;
  const failed = results.filter(result => result.status === "FAIL").length;

  console.log(`\nPassed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total: ${results.length}`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error("Fatal verifier error:", error.stack || error.message);
  process.exitCode = 1;
});