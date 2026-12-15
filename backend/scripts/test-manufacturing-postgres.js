const { randomUUID } = require("node:crypto");
const admin = require("../src/db/admin-pool");
const runtime = require("../src/db/pool");
const repo = require("../src/manufacturing/postgres-execution.cjs");

const id = randomUUID();
const suffix = id.replace(/-/g, "").slice(0, 12).toUpperCase();
const tenantId = id;
const rawItemId = randomUUID();
const productItemId = randomUUID();
const warehouseId = randomUUID();
const bomId = randomUUID();
const workOrderA = randomUUID();
const workOrderB = randomUUID();

function assert(condition, message) {
  if (!condition) throw new Error(message);
  console.log("PASS " + message);
}

async function createWorkOrder(client, workOrderId, number) {
  await client.query(`
    INSERT INTO work_orders
      (id, tenant_id, work_order_number, bom_id, planned_quantity, completed_quantity, status)
    VALUES ($1, $2, $3, $4, 10, 0, 'planned')
  `, [workOrderId, tenantId, number, bomId]);
}

(async () => {
  let setupComplete = false;

  try {
    await admin.query("BEGIN");

    await admin.query(`
      INSERT INTO tenants (id, tenant_slug, name, status)
      VALUES ($1, $2, $3, 'active')
    `, [tenantId, "mfg-test-" + suffix.toLowerCase(), "Manufacturing Integration Test " + suffix]);

    await admin.query(`
      INSERT INTO items (id, tenant_id, sku, name, unit, reorder_level)
      VALUES
        ($1, $3, $4, 'Integration Test Raw Material', 'each', 0),
        ($2, $3, $5, 'Integration Test Finished Product', 'each', 0)
    `, [rawItemId, productItemId, tenantId, "RAW-" + suffix, "FG-" + suffix]);

    await admin.query(`
      INSERT INTO warehouses (id, tenant_id, warehouse_code, name, status)
      VALUES ($1, $2, $3, 'Integration Test Warehouse', 'active')
    `, [warehouseId, tenantId, "WH-" + suffix]);

    await admin.query(`
      INSERT INTO bills_of_materials
        (id, tenant_id, bom_code, product_item_id, version, status)
      VALUES ($1, $2, $3, $4, 1, 'active')
    `, [bomId, tenantId, "BOM-" + suffix, productItemId]);

    await createWorkOrder(admin, workOrderA, "WO-A-" + suffix);
    await createWorkOrder(admin, workOrderB, "WO-B-" + suffix);

    await admin.query(`
      INSERT INTO inventory_balances
        (tenant_id, warehouse_id, item_id, on_hand, reserved)
      VALUES ($1, $2, $3, 10, 0)
    `, [tenantId, warehouseId, rawItemId]);

    await admin.query("COMMIT");
    setupComplete = true;
    console.log("PASS isolated PostgreSQL fixtures created");

    const requestA = repo.reserveMaterials({
      tenantId,
      workOrderId: workOrderA,
      warehouseId,
      items: [{ itemId: rawItemId, quantity: 7 }],
      idempotencyKey: "competition-A-" + suffix
    });

    const requestB = repo.reserveMaterials({
      tenantId,
      workOrderId: workOrderB,
      warehouseId,
      items: [{ itemId: rawItemId, quantity: 7 }],
      idempotencyKey: "competition-B-" + suffix
    });

    const competition = await Promise.allSettled([requestA, requestB]);
    console.log("COMPETITION DETAILS:");
    competition.forEach((result, index) => {
      if (result.status === "fulfilled") {
        console.log("Request " + (index + 1) + ": SUCCESS", JSON.stringify(result.value));
      } else {
        console.log("Request " + (index + 1) + ": FAILED", result.reason && result.reason.stack || String(result.reason));
      }
    });

    const successes = competition.filter(x => x.status === "fulfilled").length;
    const rejected = competition.filter(x => x.status === "rejected");
    const failures = rejected.length;

    assert(successes === 1 && failures === 1,
      "competing reservations allow exactly one 7-unit reservation against 10 units");

    assert(
      String(rejected[0].reason && rejected[0].reason.message || "")
        .includes("Insufficient available stock"),
      "losing reservation is rejected specifically because available stock is insufficient"
    );

    const winnerId = competition[0].status === "fulfilled" ? workOrderA : workOrderB;
    const winnerKey = competition[0].status === "fulfilled"
      ? "competition-A-" + suffix
      : "competition-B-" + suffix;

    const balance = await admin.query(`
      SELECT on_hand, reserved
      FROM inventory_balances
      WHERE tenant_id = $1 AND warehouse_id = $2 AND item_id = $3
    `, [tenantId, warehouseId, rawItemId]);

    assert(Number(balance.rows[0].on_hand) === 10 &&
           Number(balance.rows[0].reserved) === 7,
      "physical stock remains 10 and reserved stock is exactly 7");

    const reservationQuery = await admin.query(`
      SELECT id, quantity, status
      FROM material_reservations
      WHERE tenant_id = $1 AND work_order_id = $2
    `, [tenantId, winnerId]);

    assert(reservationQuery.rowCount === 1, "winning work order has exactly one reservation");

    const reservationId = reservationQuery.rows[0].id;

    await repo.reserveMaterials({
      tenantId,
      workOrderId: winnerId,
      warehouseId,
      items: [{ itemId: rawItemId, quantity: 7 }],
      idempotencyKey: winnerKey
    });

    const duplicateCheck = await admin.query(`
      SELECT COUNT(*)::int AS total
      FROM material_reservations
      WHERE tenant_id = $1 AND work_order_id = $2
    `, [tenantId, winnerId]);

    assert(duplicateCheck.rows[0].total === 1,
      "identical reservation retry does not create duplicate reservation");

    await repo.consumeReservation({
      tenantId,
      reservationId,
      idempotencyKey: "consume-" + suffix
    });

    const consumed = await admin.query(`
      SELECT status FROM material_reservations
      WHERE tenant_id = $1 AND id = $2
    `, [tenantId, reservationId]);

    assert(consumed.rows[0].status === "consumed",
      "material reservation is durably marked consumed");

    const afterConsumption = await admin.query(`
      SELECT on_hand, reserved
      FROM inventory_balances
      WHERE tenant_id = $1 AND warehouse_id = $2 AND item_id = $3
    `, [tenantId, warehouseId, rawItemId]);

    assert(Number(afterConsumption.rows[0].on_hand) === 3 &&
           Number(afterConsumption.rows[0].reserved) === 0,
      "consumption atomically reduces on-hand and reserved stock");

    const ledger = await admin.query(`
      SELECT COUNT(*)::int AS total
      FROM inventory_ledger
      WHERE tenant_id = $1
        AND reference_type = 'material_reservation'
        AND reference_id = $2
        AND transaction_type = 'issue'
    `, [tenantId, reservationId]);

    assert(ledger.rows[0].total === 1,
      "material consumption creates exactly one issue ledger entry");

    const batchNumber = "BATCH-" + suffix;

    await repo.createProductionBatch({
      tenantId,
      workOrderId: winnerId,
      batchNumber,
      quantity: 5,
      idempotencyKey: "batch-" + suffix
    });

    const batchQuery = await admin.query(`
      SELECT id FROM production_batches
      WHERE tenant_id = $1 AND batch_number = $2
    `, [tenantId, batchNumber]);

    assert(batchQuery.rowCount === 1, "production batch persisted in PostgreSQL");

    const batchId = batchQuery.rows[0].id;

    await repo.linkConsumedMaterialToBatch({
      tenantId,
      batchId,
      reservationId,
      idempotencyKey: "trace-" + suffix
    });

    const trace = await admin.query(`
      SELECT
        bi.quantity,
        bi.item_id,
        bi.warehouse_id,
        r.status AS reservation_status
      FROM production_batch_inputs bi
      JOIN material_reservations r
        ON r.id = bi.reservation_id AND r.tenant_id = bi.tenant_id
      WHERE bi.tenant_id = $1 AND bi.batch_id = $2
    `, [tenantId, batchId]);

    assert(trace.rowCount === 1 &&
           trace.rows[0].reservation_status === "consumed" &&
           trace.rows[0].item_id === rawItemId,
      "production batch has durable source-material traceability");

    let oversizedBatchRejected = false;

    try {
      await repo.createProductionBatch({
        tenantId,
        workOrderId: winnerId,
        batchNumber: "OVER-" + suffix,
        quantity: 6,
        idempotencyKey: "oversized-" + suffix
      });
    } catch (error) {
      oversizedBatchRejected =
        error.message === "Batch quantity exceeds remaining work-order quantity.";
    }

    assert(oversizedBatchRejected,
      "additional batch cannot exceed the work order's remaining planned quantity");

    const batchCount = await admin.query(`
      SELECT COUNT(*)::int AS total
      FROM production_batches
      WHERE tenant_id = $1 AND work_order_id = $2
    `, [tenantId, winnerId]);

    assert(batchCount.rows[0].total === 1,
      "rejected oversized batch leaves existing production batches unchanged");
    console.log("\nPOSTGRES MANUFACTURING INTEGRATION RESULTS");
    console.log("Tenant: " + tenantId);
    console.log("Work order: " + winnerId);
    console.log("Reservation: " + reservationId);
    console.log("Production batch: " + batchId);
    console.log("Fixture records retained under isolated test tenant.");
    console.log("ALL DATABASE INTEGRATION ASSERTIONS PASSED");
  } catch (error) {
    try { await admin.query("ROLLBACK"); } catch {}
    console.error("INTEGRATION TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await runtime.end();
    await admin.end();
  }
})();