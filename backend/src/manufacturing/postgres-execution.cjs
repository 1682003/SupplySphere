"use strict";

const crypto = require("node:crypto");
const pool = require("../db/pool");

function requiredString(value, name, max = 120) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(`${name} is invalid.`);
  }
  return value.trim();
}

function positiveQuantity(value, name = "quantity") {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > 99999999999) {
    throw new Error(`${name} must be a positive number.`);
  }
  return number;
}

function hashPayload(value) {
  return crypto.createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex");
}

async function transaction(tenantId, callback) {
  requiredString(tenantId, "tenantId", 64);

  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.tenant_id', $1, true)",
      [tenantId]
    );

    const result = await callback(client);

    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {}
    throw error;
  } finally {
    client.release();
  }
}

async function idempotent(client, tenantId, key, operation, payload, callback) {
  const idempotencyKey = requiredString(key, "idempotencyKey");
  const payloadHash = hashPayload(payload);

  await client.query(
    `INSERT INTO manufacturing_execution_requests
       (tenant_id, idempotency_key, operation_type, payload_hash)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
    [tenantId, idempotencyKey, operation, payloadHash]
  );

  const existing = await client.query(
    `SELECT operation_type, payload_hash, response
     FROM manufacturing_execution_requests
     WHERE tenant_id = $1 AND idempotency_key = $2
     FOR UPDATE`,
    [tenantId, idempotencyKey]
  );

  const request = existing.rows[0];

  if (!request || request.operation_type !== operation ||
      request.payload_hash !== payloadHash) {
    throw new Error("Idempotency key was already used with different input.");
  }

  if (request.response !== null) {
    return request.response;
  }

  const response = await callback();

  await client.query(
    `UPDATE manufacturing_execution_requests
     SET response = $3::jsonb
     WHERE tenant_id = $1 AND idempotency_key = $2`,
    [tenantId, idempotencyKey, JSON.stringify(response)]
  );

  return response;
}

async function reserveMaterials({
  tenantId,
  workOrderId,
  warehouseId,
  items,
  idempotencyKey
}) {
  requiredString(workOrderId, "workOrderId", 64);
  requiredString(warehouseId, "warehouseId", 64);

  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    throw new Error("items must contain between 1 and 100 entries.");
  }

  const normalized = items.map((entry) => ({
    itemId: requiredString(entry.itemId, "itemId", 64),
    quantity: positiveQuantity(entry.quantity)
  })).sort((a, b) => a.itemId.localeCompare(b.itemId));

  if (new Set(normalized.map((entry) => entry.itemId)).size !== normalized.length) {
    throw new Error("Duplicate item IDs are not allowed in one reservation.");
  }

  const payload = { workOrderId, warehouseId, items: normalized };

  return transaction(tenantId, async (client) => {
    return idempotent(
      client, tenantId, idempotencyKey, "reserve_materials", payload,
      async () => {
        const workOrder = await client.query(
          `SELECT id, status
           FROM work_orders
           WHERE tenant_id = $1 AND id = $2
           FOR UPDATE`,
          [tenantId, workOrderId]
        );

        if (!workOrder.rowCount) throw new Error("Work order not found.");
        if (!["planned", "materials_reserved"].includes(workOrder.rows[0].status)) {
          throw new Error("Work order cannot accept material reservations.");
        }

        const locked = [];

        for (const entry of normalized) {
          const result = await client.query(
            `SELECT id, on_hand, reserved
             FROM inventory_balances
             WHERE tenant_id = $1
               AND warehouse_id = $2
               AND item_id = $3
             FOR UPDATE`,
            [tenantId, warehouseId, entry.itemId]
          );

          if (!result.rowCount) {
            throw new Error(`Inventory balance not found for item ${entry.itemId}.`);
          }

          const row = result.rows[0];
          const available = Number(row.on_hand) - Number(row.reserved);

          if (available + 0.0000001 < entry.quantity) {
            throw new Error(`Insufficient available stock for item ${entry.itemId}.`);
          }

          locked.push({ ...entry, balanceId: row.id });
        }

        const reservations = [];

        for (const entry of locked) {
          await client.query(
            `UPDATE inventory_balances
             SET reserved = reserved + $4, updated_at = NOW()
             WHERE tenant_id = $1 AND warehouse_id = $2 AND item_id = $3`,
            [tenantId, warehouseId, entry.itemId, entry.quantity]
          );

          const inserted = await client.query(
            `INSERT INTO material_reservations
               (tenant_id, work_order_id, warehouse_id, item_id, quantity, status)
             VALUES ($1, $2, $3, $4, $5, 'reserved')
             RETURNING id, item_id, quantity, status`,
            [tenantId, workOrderId, warehouseId, entry.itemId, entry.quantity]
          );

          reservations.push(inserted.rows[0]);
        }

        await client.query(
          `UPDATE work_orders
           SET status = 'materials_reserved'
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, workOrderId]
        );

        return { workOrderId, reservations };
      }
    );
  });
}

async function consumeReservation({
  tenantId,
  reservationId,
  idempotencyKey
}) {
  requiredString(reservationId, "reservationId", 64);

  const payload = { reservationId };

  return transaction(tenantId, async (client) => {
    return idempotent(
      client, tenantId, idempotencyKey, "consume_reservation", payload,
      async () => {
        const result = await client.query(
          `SELECT id, work_order_id, warehouse_id, item_id, quantity, status
           FROM material_reservations
           WHERE tenant_id = $1 AND id = $2
           FOR UPDATE`,
          [tenantId, reservationId]
        );

        if (!result.rowCount) throw new Error("Reservation not found.");

        const reservation = result.rows[0];

        if (reservation.status !== "reserved") {
          throw new Error("Only active reservations can be consumed.");
        }

        const balance = await client.query(
          `UPDATE inventory_balances
           SET on_hand = on_hand - $4,
               reserved = reserved - $4,
               updated_at = NOW()
           WHERE tenant_id = $1
             AND warehouse_id = $2
             AND item_id = $3
             AND on_hand >= $4
             AND reserved >= $4
           RETURNING id`,
          [
            tenantId,
            reservation.warehouse_id,
            reservation.item_id,
            reservation.quantity
          ]
        );

        if (!balance.rowCount) {
          throw new Error("Inventory changed or reserved balance is insufficient.");
        }

        const ledgerKey = `mfg:${tenantId}:${idempotencyKey}`;
        if (ledgerKey.length > 120) {
          throw new Error("Idempotency key is too long for inventory ledger.");
        }

        await client.query(
          `INSERT INTO inventory_ledger
             (tenant_id, warehouse_id, item_id, transaction_type,
              quantity_delta, reference_type, reference_id, idempotency_key)
           VALUES ($1, $2, $3, 'issue', $4, 'material_reservation', $5, $6)`,
          [
            tenantId,
            reservation.warehouse_id,
            reservation.item_id,
            -Number(reservation.quantity),
            reservation.id,
            ledgerKey
          ]
        );

        await client.query(
          `UPDATE material_reservations
           SET status = 'consumed'
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, reservation.id]
        );

        return {
          reservationId: reservation.id,
          itemId: reservation.item_id,
          consumedQuantity: Number(reservation.quantity),
          status: "consumed"
        };
      }
    );
  });
}

async function createProductionBatch({
  tenantId,
  workOrderId,
  batchNumber,
  quantity,
  idempotencyKey
}) {
  requiredString(workOrderId, "workOrderId", 64);
  requiredString(batchNumber, "batchNumber", 60);
  const normalizedQuantity = positiveQuantity(quantity);

  const payload = { workOrderId, batchNumber, quantity: normalizedQuantity };

  return transaction(tenantId, async (client) => {
    return idempotent(
      client, tenantId, idempotencyKey, "create_production_batch", payload,
      async () => {
        const workOrder = await client.query(
          `SELECT id, planned_quantity, completed_quantity, status
           FROM work_orders
           WHERE tenant_id = $1 AND id = $2
           FOR UPDATE`,
          [tenantId, workOrderId]
        );

        if (!workOrder.rowCount) throw new Error("Work order not found.");

        const order = workOrder.rows[0];

        if (!["materials_reserved", "in_progress"].includes(order.status)) {
          throw new Error("Work order is not ready for production.");
        }

        const batchTotals = await client.query(
          `SELECT
             COALESCE(SUM(quantity) FILTER (WHERE status = 'open'), 0) AS open_quantity,
             COALESCE(SUM(quantity) FILTER (WHERE status = 'completed'), 0) AS completed_batch_quantity
           FROM production_batches
           WHERE tenant_id = $1 AND work_order_id = $2`,
          [tenantId, workOrderId]
        );

        const completedQuantity = Math.max(
          Number(order.completed_quantity),
          Number(batchTotals.rows[0].completed_batch_quantity)
        );

        const alreadyAllocated = completedQuantity +
          Number(batchTotals.rows[0].open_quantity);

        const remaining = Number(order.planned_quantity) - alreadyAllocated;

        if (normalizedQuantity > remaining) {
          throw new Error("Batch quantity exceeds remaining work-order quantity.");
        }

        const inserted = await client.query(
          `INSERT INTO production_batches
             (tenant_id, batch_number, work_order_id, quantity, status)
           VALUES ($1, $2, $3, $4, 'open')
           RETURNING id, batch_number, work_order_id, quantity, status`,
          [tenantId, batchNumber, workOrderId, normalizedQuantity]
        );

        await client.query(
          `UPDATE work_orders
           SET status = 'in_progress'
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, workOrderId]
        );

        return inserted.rows[0];
      }
    );
  });
}

async function linkConsumedMaterialToBatch({
  tenantId,
  batchId,
  reservationId,
  idempotencyKey
}) {
  requiredString(batchId, "batchId", 64);
  requiredString(reservationId, "reservationId", 64);

  const payload = { batchId, reservationId };

  return transaction(tenantId, async (client) => {
    return idempotent(
      client, tenantId, idempotencyKey, "link_batch_material", payload,
      async () => {
        const batch = await client.query(
          `SELECT id, work_order_id, status
           FROM production_batches
           WHERE tenant_id = $1 AND id = $2
           FOR UPDATE`,
          [tenantId, batchId]
        );

        if (!batch.rowCount) throw new Error("Production batch not found.");
        if (batch.rows[0].status !== "open") {
          throw new Error("Material traceability can only be added to open batches.");
        }

        const reservation = await client.query(
          `SELECT id, work_order_id, warehouse_id, item_id, quantity, status
           FROM material_reservations
           WHERE tenant_id = $1 AND id = $2
           FOR UPDATE`,
          [tenantId, reservationId]
        );

        if (!reservation.rowCount) throw new Error("Reservation not found.");

        const input = reservation.rows[0];

        if (input.work_order_id !== batch.rows[0].work_order_id) {
          throw new Error("Reservation and batch belong to different work orders.");
        }

        if (input.status !== "consumed") {
          throw new Error("Only consumed reservations can be linked to a batch.");
        }

        const inserted = await client.query(
          `INSERT INTO production_batch_inputs
             (tenant_id, batch_id, reservation_id, item_id, warehouse_id, quantity)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, batch_id, reservation_id, item_id, quantity`,
          [
            tenantId, batchId, reservationId,
            input.item_id, input.warehouse_id, input.quantity
          ]
        );

        return inserted.rows[0];
      }
    );
  });
}


async function inspectAndReleaseBatch({
  tenantId,
  batchId,
  inspectionNumber,
  decision,
  notes,
  warehouseId,
  idempotencyKey
}) {
  requiredString(batchId, "batchId", 64);
  requiredString(inspectionNumber, "inspectionNumber", 60);
  requiredString(warehouseId, "warehouseId", 64);

  if (!["passed", "rejected"].includes(decision)) {
    throw new Error("Decision must be passed or rejected.");
  }

  if (notes !== undefined && notes !== null &&
      (typeof notes !== "string" || notes.length > 1000)) {
    throw new Error("Inspection notes must be a string of at most 1000 characters.");
  }

  const normalizedNotes = notes == null ? null : notes.trim();
  const payload = {
    batchId,
    inspectionNumber,
    decision,
    notes: normalizedNotes,
    warehouseId
  };

  return transaction(tenantId, async (client) => {
    return idempotent(
      client,
      tenantId,
      idempotencyKey,
      "inspect_and_release_batch",
      payload,
      async () => {
        const batchResult = await client.query(
          `SELECT
             b.id,
             b.batch_number,
             b.work_order_id,
             b.quantity,
             b.status,
             wo.bom_id,
             wo.planned_quantity,
             wo.completed_quantity,
             bom.product_item_id
           FROM production_batches b
           JOIN work_orders wo
             ON wo.tenant_id = b.tenant_id
            AND wo.id = b.work_order_id
           JOIN bills_of_materials bom
             ON bom.tenant_id = wo.tenant_id
            AND bom.id = wo.bom_id
           WHERE b.tenant_id = $1
             AND b.id = $2
           FOR UPDATE OF b, wo`,
          [tenantId, batchId]
        );

        if (!batchResult.rowCount) {
          throw new Error("Production batch not found.");
        }

        const batch = batchResult.rows[0];

        if (batch.status !== "open") {
          throw new Error("Batch is not awaiting quality inspection.");
        }

        const inspection = await client.query(
          `INSERT INTO quality_inspections
             (tenant_id, inspection_number, batch_id, result, notes)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, inspection_number, batch_id, result, notes, inspected_at`,
          [
            tenantId,
            inspectionNumber,
            batchId,
            decision === "passed" ? "passed" : "failed",
            normalizedNotes
          ]
        );

        if (decision === "rejected") {
          await client.query(
            `UPDATE production_batches
             SET status = 'rejected'
             WHERE tenant_id = $1 AND id = $2`,
            [tenantId, batchId]
          );

          return {
            batchId,
            batchNumber: batch.batch_number,
            status: "rejected",
            inspection: inspection.rows[0],
            finishedGoodsReceived: false,
            reason: "Quality inspection failed."
          };
        }

        const quantity = Number(batch.quantity);
        const completed = Number(batch.completed_quantity);
        const planned = Number(batch.planned_quantity);

        if (!Number.isFinite(quantity) || quantity <= 0 ||
            completed + quantity > planned + 0.0000001) {
          throw new Error("Finished batch quantity exceeds remaining work-order quantity.");
        }

        const balance = await client.query(
          `INSERT INTO inventory_balances
             (tenant_id, warehouse_id, item_id, on_hand, reserved, updated_at)
           VALUES ($1, $2, $3, $4, 0, NOW())
           ON CONFLICT (warehouse_id, item_id)
           DO UPDATE SET
             on_hand = inventory_balances.on_hand + EXCLUDED.on_hand,
             updated_at = NOW()
           WHERE inventory_balances.tenant_id = EXCLUDED.tenant_id
           RETURNING id, on_hand, reserved`,
          [
            tenantId,
            warehouseId,
            batch.product_item_id,
            quantity
          ]
        );

        if (!balance.rowCount) {
          throw new Error("Finished-goods inventory balance could not be updated.");
        }

        const ledgerKey = `mfg:${tenantId}:${idempotencyKey}`;

        if (ledgerKey.length > 120) {
          throw new Error("Idempotency key is too long for inventory ledger.");
        }

        await client.query(
          `INSERT INTO inventory_ledger
             (tenant_id, warehouse_id, item_id, transaction_type,
              quantity_delta, reference_type, reference_id, idempotency_key)
           VALUES ($1, $2, $3, 'production', $4, 'production_batch', $5, $6)`,
          [
            tenantId,
            warehouseId,
            batch.product_item_id,
            quantity,
            batchId,
            ledgerKey
          ]
        );

        await client.query(
          `UPDATE production_batches
           SET status = 'completed',
               produced_at = COALESCE(produced_at, NOW())
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, batchId]
        );

        const newCompleted = completed + quantity;

        await client.query(
          `UPDATE work_orders
           SET completed_quantity = $3,
               status = CASE
                 WHEN $3 >= planned_quantity THEN 'completed'
                 ELSE 'in_progress'
               END
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, batch.work_order_id, newCompleted]
        );

        return {
          batchId,
          batchNumber: batch.batch_number,
          status: "completed",
          inspection: inspection.rows[0],
          finishedGoodsReceived: true,
          finishedItemId: batch.product_item_id,
          warehouseId,
          receivedQuantity: quantity,
          inventory: balance.rows[0],
          workOrderCompletedQuantity: newCompleted,
          workOrderStatus: newCompleted >= planned ? "completed" : "in_progress"
        };
      }
    );
  });
}

async function listQualityInspections({ tenantId, batchId, limit = 50 }) {
  requiredString(tenantId, "tenantId", 64);

  const normalizedLimit = Math.max(1, Math.min(100, Number(limit) || 50));

  return transaction(tenantId, async (client) => {
    const values = [tenantId];
    let where = "tenant_id = $1";

    if (batchId) {
      requiredString(batchId, "batchId", 64);
      values.push(batchId);
      where += " AND batch_id = $2";
    }

    values.push(normalizedLimit);

    const result = await client.query(
      `SELECT id, inspection_number, batch_id, result, notes, inspected_at
       FROM quality_inspections
       WHERE ${where}
       ORDER BY inspected_at DESC
       LIMIT $${values.length}`,
      values
    );

    return result.rows;
  });
}
module.exports = {
  reserveMaterials,
  consumeReservation,
  createProductionBatch,
  linkConsumedMaterialToBatch,
  inspectAndReleaseBatch,
  listQualityInspections
};