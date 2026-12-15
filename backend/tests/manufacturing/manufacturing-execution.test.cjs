"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { ManufacturingExecutionEngine } = require("../../src/manufacturing/manufacturing-execution.cjs");

function fixture() {
  const engine = new ManufacturingExecutionEngine();
  engine.registerStock({
    tenantId: "tenant-a", itemId: "steel", warehouseId: "wh-1",
    lotId: "steel-lot-1", quantity: 100
  });
  engine.createOrder({
    tenantId: "tenant-a", orderId: "wo-1",
    outputItemId: "finished-part", plannedOutput: 10,
    materials: [{
      itemId: "steel", warehouseId: "wh-1",
      lotId: "steel-lot-1", required: 20
    }]
  });
  return engine;
}

function reserveAndStart(engine) {
  engine.reserveMaterials({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 1, idempotencyKey: "reserve-1"
  });
  engine.startProduction({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 2, idempotencyKey: "start-1"
  });
}

test("reserves materials without changing physical stock", () => {
  const engine = fixture();
  engine.reserveMaterials({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 1, idempotencyKey: "r1"
  });
  const stock = engine.getStock("tenant-a", "steel", "wh-1", "steel-lot-1");
  assert.equal(stock.available, 100);
  assert.equal(stock.reserved, 20);
});

test("rejects over-allocation across competing work orders", () => {
  const engine = fixture();
  engine.createOrder({
    tenantId: "tenant-a", orderId: "wo-2",
    outputItemId: "part-2", plannedOutput: 10,
    materials: [{ itemId: "steel", warehouseId: "wh-1", lotId: "steel-lot-1", required: 90 }]
  });
  engine.reserveMaterials({
    tenantId: "tenant-a", orderId: "wo-1", expectedVersion: 1, idempotencyKey: "r1"
  });
  assert.throws(() => engine.reserveMaterials({
    tenantId: "tenant-a", orderId: "wo-2", expectedVersion: 1, idempotencyKey: "r2"
  }), { code: "INSUFFICIENT_STOCK" });
});

test("rejects partial reservation when one BOM component is unavailable", () => {
  const engine = fixture();
  engine.createOrder({
    tenantId: "tenant-a", orderId: "wo-2",
    outputItemId: "part-2", plannedOutput: 5,
    materials: [
      { itemId: "steel", warehouseId: "wh-1", lotId: "steel-lot-1", required: 10 },
      { itemId: "missing", warehouseId: "wh-1", lotId: "missing-lot", required: 2 }
    ]
  });
  assert.throws(() => engine.reserveMaterials({
    tenantId: "tenant-a", orderId: "wo-2", expectedVersion: 1, idempotencyKey: "r2"
  }), { code: "INSUFFICIENT_STOCK" });
  assert.equal(engine.getStock("tenant-a", "steel", "wh-1", "steel-lot-1").reserved, 0);
});

test("consumes reserved materials and records ledger entry", () => {
  const engine = fixture();
  reserveAndStart(engine);
  engine.consumeMaterials({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 3, idempotencyKey: "consume-1"
  });
  const stock = engine.getStock("tenant-a", "steel", "wh-1", "steel-lot-1");
  assert.equal(stock.available, 80);
  assert.equal(stock.reserved, 0);
  assert.ok(engine.listLedger("tenant-a").some((x) => x.type === "material_consumption"));
});

test("rejects stale work order versions", () => {
  const engine = fixture();
  assert.throws(() => engine.reserveMaterials({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 99, idempotencyKey: "r1"
  }), { code: "VERSION_CONFLICT" });
});

test("records output batch with source lot traceability", () => {
  const engine = fixture();
  reserveAndStart(engine);
  engine.consumeMaterials({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 3, idempotencyKey: "c1"
  });
  const batch = engine.recordOutput({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 4, batchId: "batch-1",
    quantity: 9, idempotencyKey: "output-1"
  });
  assert.equal(batch.status, "quality_hold");
  assert.equal(batch.sourceMaterials[0].lotId, "steel-lot-1");
});

test("blocks dispatch while quality is on hold", () => {
  const engine = fixture();
  reserveAndStart(engine);
  engine.consumeMaterials({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 3, idempotencyKey: "c1"
  });
  engine.recordOutput({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 4, batchId: "batch-1",
    quantity: 9, idempotencyKey: "o1"
  });
  assert.throws(() => engine.dispatch({
    tenantId: "tenant-a", batchId: "batch-1",
    quantity: 1, idempotencyKey: "d1"
  }), { code: "QUALITY_HOLD" });
});

test("releases passed batch into finished goods and permits dispatch", () => {
  const engine = fixture();
  reserveAndStart(engine);
  engine.consumeMaterials({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 3, idempotencyKey: "c1"
  });
  engine.recordOutput({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 4, batchId: "batch-1",
    quantity: 9, idempotencyKey: "o1"
  });
  engine.inspectBatch({
    tenantId: "tenant-a", batchId: "batch-1",
    decision: "passed", idempotencyKey: "q1"
  });
  const result = engine.dispatch({
    tenantId: "tenant-a", batchId: "batch-1",
    quantity: 4, idempotencyKey: "d1"
  });
  assert.equal(result.remaining, 5);
  assert.ok(engine.listLedger("tenant-a").some((x) => x.type === "finished_goods_receipt"));
  assert.ok(engine.listLedger("tenant-a").some((x) => x.type === "dispatch"));
});

test("rejected quality batch cannot be dispatched", () => {
  const engine = fixture();
  reserveAndStart(engine);
  engine.consumeMaterials({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 3, idempotencyKey: "c1"
  });
  engine.recordOutput({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 4, batchId: "batch-1",
    quantity: 9, idempotencyKey: "o1"
  });
  engine.inspectBatch({
    tenantId: "tenant-a", batchId: "batch-1",
    decision: "rejected", idempotencyKey: "q1"
  });
  assert.throws(() => engine.dispatch({
    tenantId: "tenant-a", batchId: "batch-1",
    quantity: 1, idempotencyKey: "d1"
  }), { code: "QUALITY_HOLD" });
});

test("prevents cross-tenant batch access", () => {
  const engine = fixture();
  assert.throws(() => engine.getBatch("tenant-b", "batch-1"), {
    code: "BATCH_NOT_FOUND"
  });
});

test("rejects reuse of idempotency key with changed payload", () => {
  const engine = fixture();
  engine.reserveMaterials({
    tenantId: "tenant-a", orderId: "wo-1",
    expectedVersion: 1, idempotencyKey: "same-key"
  });
  assert.throws(() => engine.executeIdempotent(
    "tenant-a", "same-key", { changed: true }, () => ({ ok: true })
  ), { code: "IDEMPOTENCY_CONFLICT" });
});