const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const pool = require("../src/db/pool");

const results = [];

async function check(name, operation) {
  try {
    await operation();
    results.push({ name, status: "PASS", details: "Passed" });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    results.push({ name, status: "FAIL", details: error.message });
    console.error(`[FAIL] ${name}: ${error.message}`);
  }
}

async function expectError(client, sql, values, expectedCode) {
  const savepoint = `sp_${crypto.randomBytes(5).toString("hex")}`;
  await client.query(`SAVEPOINT ${savepoint}`);

  let caught = null;

  try {
    await client.query(sql, values);
  } catch (error) {
    caught = error;
  }

  await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
  await client.query(`RELEASE SAVEPOINT ${savepoint}`);

  assert.ok(caught, "Expected database operation to fail");
  assert.equal(caught.code, expectedCode, caught.message);
}

async function main() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const roleResult = await client.query(`
      SELECT current_user AS username, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = current_user
    `);

    const dbRole = roleResult.rows[0];

    await check("Application database role does not bypass RLS", async () => {
      assert.ok(dbRole, "Database role not found");
      assert.equal(dbRole.rolsuper, false, "Application role must not be superuser");
      assert.equal(dbRole.rolbypassrls, false, "Application role must not bypass RLS");
    });

    const tenantResult = await client.query(
      `SELECT id FROM tenants WHERE tenant_slug = $1 AND status = 'active'`,
      ["supplysphere-demo"]
    );

    assert.equal(tenantResult.rowCount, 1, "Demo tenant must exist");

    const tenantA = tenantResult.rows[0].id;

    const tenantBResult = await client.query(
      `INSERT INTO tenants(tenant_slug,name)
       VALUES ($1,$2)
       RETURNING id`,
      [`rls-test-${crypto.randomUUID().slice(0, 8)}`, "RLS Test Tenant"]
    );

    const tenantB = tenantBResult.rows[0].id;

    await client.query(
      "SELECT set_config('app.tenant_id', $1, true)",
      [tenantA]
    );

    await check("All business tables have tenant RLS enabled", async () => {
      const result = await client.query(`
        SELECT c.relname,
               c.relrowsecurity,
               c.relforcerowsecurity
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname = ANY($1::text[])
      `, [[
        "suppliers","warehouses","items","purchase_orders",
        "purchase_order_items","goods_receipts","goods_receipt_items",
        "inventory_balances","inventory_ledger","bills_of_materials",
        "bom_components","work_orders","material_reservations",
        "production_batches","quality_inspections"
      ]]);

      assert.equal(result.rowCount, 15);

      for (const table of result.rows) {
        assert.equal(table.relrowsecurity, true, `${table.relname}: RLS disabled`);
        assert.equal(table.relforcerowsecurity, true, `${table.relname}: FORCE RLS disabled`);
      }
    });

    const unique = () => `RLS-${crypto.randomUUID()}`;

    const supplier = await client.query(
      `INSERT INTO suppliers(tenant_id,supplier_code,name,email)
       VALUES ($1,$2,$3,$4)
       RETURNING id`,
      [tenantA, unique(), "RLS Verification Supplier", "rls@example.test"]
    );

    const supplierId = supplier.rows[0].id;

    await check("Tenant A can read its own inserted supplier", async () => {
      const result = await client.query(
        "SELECT id FROM suppliers WHERE id = $1",
        [supplierId]
      );
      assert.equal(result.rowCount, 1);
    });

    await client.query(
      "SELECT set_config('app.tenant_id', $1, true)",
      [tenantB]
    );

    await check("Tenant B cannot read Tenant A supplier", async () => {
      const result = await client.query(
        "SELECT id FROM suppliers WHERE id = $1",
        [supplierId]
      );
      assert.equal(result.rowCount, 0);
    });

    await check("Tenant B cannot update Tenant A supplier", async () => {
      const result = await client.query(
        "UPDATE suppliers SET name = $1 WHERE id = $2",
        ["Unauthorized update", supplierId]
      );
      assert.equal(result.rowCount, 0);
    });

    await check("RLS rejects forged tenant ownership on insert", async () => {
      await expectError(
        client,
        `INSERT INTO suppliers(tenant_id,supplier_code,name)
         VALUES ($1,$2,$3)`,
        [tenantA, unique(), "Forged Tenant Supplier"],
        "42501"
      );
    });

    await check("Composite tenant foreign key blocks cross-tenant supplier reference", async () => {
      await expectError(
        client,
        `INSERT INTO purchase_orders(tenant_id,po_number,supplier_id)
         VALUES ($1,$2,$3)`,
        [tenantB, unique(), supplierId],
        "23503"
      );
    });

    await client.query("SELECT set_config('app.tenant_id', '', true)");

    await check("Missing tenant context returns no business records", async () => {
      const result = await client.query("SELECT id FROM suppliers");
      assert.equal(result.rowCount, 0);
    });

    await client.query(
      "SELECT set_config('app.tenant_id', $1, true)",
      [tenantA]
    );

    const warehouse = await client.query(
      `INSERT INTO warehouses(tenant_id,warehouse_code,name)
       VALUES ($1,$2,$3) RETURNING id`,
      [tenantA, unique(), "Verification Warehouse"]
    );

    const item = await client.query(
      `INSERT INTO items(tenant_id,sku,name)
       VALUES ($1,$2,$3) RETURNING id`,
      [tenantA, unique(), "Verification Material"]
    );

    const secondItem = await client.query(
      `INSERT INTO items(tenant_id,sku,name)
       VALUES ($1,$2,$3) RETURNING id`,
      [tenantA, unique(), "Second Verification Material"]
    );

    const warehouseId = warehouse.rows[0].id;
    const itemId = item.rows[0].id;
    const secondItemId = secondItem.rows[0].id;

    await check("Valid tenant inventory balance", async () => {
      await client.query(
        `INSERT INTO inventory_balances
         (tenant_id,warehouse_id,item_id,on_hand,reserved)
         VALUES ($1,$2,$3,100,20)`,
        [tenantA, warehouseId, itemId]
      );
    });

    await check("Inventory duplicate constraint remains enforced", async () => {
      await expectError(
        client,
        `INSERT INTO inventory_balances
         (tenant_id,warehouse_id,item_id,on_hand,reserved)
         VALUES ($1,$2,$3,100,20)`,
        [tenantA, warehouseId, itemId],
        "23505"
      );
    });

    await check("Reserved quantity cannot exceed on-hand quantity", async () => {
      await expectError(
        client,
        `INSERT INTO inventory_balances
         (tenant_id,warehouse_id,item_id,on_hand,reserved)
         VALUES ($1,$2,$3,5,10)`,
        [tenantA, warehouseId, secondItemId],
        "23514"
      );
    });

    const ledger = await client.query(
      `INSERT INTO inventory_ledger
       (tenant_id,warehouse_id,item_id,transaction_type,quantity_delta,idempotency_key)
       VALUES ($1,$2,$3,'receipt',100,$4)
       RETURNING id`,
      [tenantA, warehouseId, itemId, unique()]
    );

    const ledgerId = ledger.rows[0].id;

    await check("Inventory ledger remains append-only", async () => {
      await expectError(
        client,
        "UPDATE inventory_ledger SET quantity_delta = 200 WHERE id = $1",
        [ledgerId],
        "P0001"
      );
    });

    await check("Purchase order rejects nonexistent supplier", async () => {
      await expectError(
        client,
        `INSERT INTO purchase_orders(tenant_id,po_number,supplier_id)
         VALUES ($1,$2,$3)`,
        [tenantA, unique(), crypto.randomUUID()],
        "23503"
      );
    });

    await check("Migration registry contains tenant migrations", async () => {
      const result = await client.query(
        `SELECT version FROM schema_migrations
         WHERE version IN (
           '001_initial_supply_chain_schema.sql',
           '002_industrial_authorization.sql',
           '003_tenant_row_level_security.sql',
           '004_tenant_composite_foreign_keys.sql'
         )`
      );

      assert.equal(result.rowCount, 4);
    });
  } catch (error) {
    results.push({
      name: "Verifier runtime",
      status: "FAIL",
      details: error.message
    });
    console.error("[FAIL] Verifier runtime:", error.message);
  } finally {
    try {
      await client.query("ROLLBACK");
    } catch (_) {}
    client.release();
    await pool.end();
  }

  console.log("\n========== TENANT DATABASE VERIFICATION ==========");

  for (const result of results) {
    console.log(`${result.status} | ${result.name} | ${result.details}`);
  }

  const passed = results.filter(item => item.status === "PASS").length;
  const failed = results.filter(item => item.status === "FAIL").length;

  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total: ${results.length}`);

  if (failed > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error("Fatal verifier error:", error.message);
  process.exitCode = 1;
});