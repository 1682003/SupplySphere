const pool = require("../src/db/admin-pool");
const crypto = require("node:crypto");

(async () => {
  try {
    const source = await pool.query(`
      SELECT tenant_id, batch_id, reservation_id, item_id, warehouse_id, quantity
      FROM production_batch_inputs
      ORDER BY created_at DESC
      LIMIT 1
    `);

    if (source.rowCount !== 1) {
      throw new Error("No existing batch-input fixture found. Run the PostgreSQL manufacturing integration test first.");
    }

    const original = source.rows[0];
    const newTenantId = crypto.randomUUID();
    const slug = "cross-tenant-test-" + crypto.randomUUID();

    await pool.query(
      `INSERT INTO tenants (id, tenant_slug, name, status)
       VALUES ($1, $2, $3, 'active')`,
      [newTenantId, slug, "Cross Tenant Security Test"]
    );

    let rejected = false;

    try {
      await pool.query(`
        INSERT INTO production_batch_inputs
          (tenant_id, batch_id, reservation_id, item_id, warehouse_id, quantity)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [
        newTenantId,
        original.batch_id,
        original.reservation_id,
        original.item_id,
        original.warehouse_id,
        original.quantity
      ]);
    } catch (error) {
      if (error.code === "23503") {
        rejected = true;
        console.log("PASS: Cross-tenant references rejected by composite foreign key.");
      } else {
        throw error;
      }
    }

    if (!rejected) {
      throw new Error("SECURITY FAILURE: Cross-tenant references were accepted.");
    }

    const check = await pool.query(`
      SELECT COUNT(*)::int AS count
      FROM production_batch_inputs
      WHERE tenant_id = $1
    `, [newTenantId]);

    if (check.rows[0].count !== 0) {
      throw new Error("Unexpected cross-tenant batch input was persisted.");
    }

    console.log("PASS: No invalid batch-input row persisted.");
  } catch (error) {
    console.error("FAIL:", error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();