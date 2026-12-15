"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ProductionWorkflowEngine,
  WorkflowError,
  STATES
} = require("../../src/workflows/production-workflow.cjs");

function createEngine() {
  let tick = 0;

  return new ProductionWorkflowEngine({
    clock: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString()
  });
}

function createOrder(engine, options = {}) {
  return engine.createOrder({
    tenantId: options.tenantId || "TENANT-A",
    orderId: options.orderId || "WO-100",
    itemId: options.itemId || "FG-100",
    quantity: options.quantity || 10,
    actorId: "planner-1",
    role: "production_planner"
  });
}

function transition(engine, orderId, targetState, role, expectedVersion, metadata = {}, extra = {}) {
  return engine.transition({
    tenantId: extra.tenantId || "TENANT-A",
    orderId,
    targetState,
    actorId: extra.actorId || "user-1",
    role,
    expectedVersion,
    idempotencyKey: extra.idempotencyKey || `${orderId}-${targetState}-${expectedVersion}`,
    metadata
  });
}

function prepareReleasedOrder(engine, orderId = "WO-100") {
  engine.registerMaterial({
    tenantId: "TENANT-A",
    itemId: "RAW-1",
    availableQuantity: 100
  });

  createOrder(engine, { orderId });

  transition(engine, orderId, STATES.PLANNED, "production_planner", 1);

  transition(
    engine,
    orderId,
    STATES.MATERIALS_RESERVED,
    "production_planner",
    2,
    {
      reservations: [{ itemId: "RAW-1", quantity: 10 }]
    }
  );

  transition(engine, orderId, STATES.RELEASED, "warehouse_operator", 3);

  return engine.getOrder("TENANT-A", orderId);
}

test("new work order starts in draft with version one", () => {
  const engine = createEngine();
  const order = createOrder(engine);

  assert.equal(order.status, STATES.DRAFT);
  assert.equal(order.version, 1);
});

test("valid work order lifecycle reaches completed", () => {
  const engine = createEngine();
  prepareReleasedOrder(engine);

  transition(engine, "WO-100", STATES.IN_PROGRESS, "production_operator", 4);

  transition(
    engine,
    "WO-100",
    STATES.QUALITY_PENDING,
    "production_operator",
    5,
    { completedQuantity: 10 }
  );

  const result = transition(
    engine,
    "WO-100",
    STATES.COMPLETED,
    "quality_inspector",
    6,
    {
      inspectionId: "QI-100",
      passed: true
    }
  );

  assert.equal(result.order.status, STATES.COMPLETED);
  assert.equal(result.order.version, 7);
  assert.equal(result.order.quality.passed, true);
});

test("invalid state transition is rejected", () => {
  const engine = createEngine();
  createOrder(engine);

  assert.throws(
    () => transition(
      engine,
      "WO-100",
      STATES.IN_PROGRESS,
      "production_operator",
      1
    ),
    error => error instanceof WorkflowError &&
      error.code === "INVALID_TRANSITION"
  );
});

test("stale optimistic version is rejected", () => {
  const engine = createEngine();
  createOrder(engine);

  transition(engine, "WO-100", STATES.PLANNED, "production_planner", 1);

  assert.throws(
    () => transition(
      engine,
      "WO-100",
      STATES.MATERIALS_RESERVED,
      "production_planner",
      1,
      { reservations: [{ itemId: "RAW-1", quantity: 1 }] }
    ),
    error => error.code === "VERSION_CONFLICT"
  );
});

test("idempotent retry does not duplicate events or increment version", () => {
  const engine = createEngine();
  createOrder(engine);

  const input = {
    tenantId: "TENANT-A",
    orderId: "WO-100",
    targetState: STATES.PLANNED,
    actorId: "planner-1",
    role: "production_planner",
    expectedVersion: 1,
    idempotencyKey: "retry-001",
    metadata: {}
  };

  const first = engine.transition(input);
  const second = engine.transition(input);

  assert.deepEqual(second, first);
  assert.equal(engine.listEvents("TENANT-A", "WO-100").length, 2);
  assert.equal(engine.getOrder("TENANT-A", "WO-100").version, 2);
});

test("idempotency key cannot be reused for a different operation", () => {
  const engine = createEngine();
  createOrder(engine);

  const input = {
    tenantId: "TENANT-A",
    orderId: "WO-100",
    targetState: STATES.PLANNED,
    actorId: "planner-1",
    role: "production_planner",
    expectedVersion: 1,
    idempotencyKey: "same-key",
    metadata: {}
  };

  engine.transition(input);

  assert.throws(
    () => engine.transition({
      ...input,
      targetState: STATES.CANCELLED
    }),
    error => error.code === "IDEMPOTENCY_CONFLICT"
  );
});

test("insufficient material does not partially reserve stock", () => {
  const engine = createEngine();

  engine.registerMaterial({
    tenantId: "TENANT-A",
    itemId: "RAW-1",
    availableQuantity: 10
  });

  engine.registerMaterial({
    tenantId: "TENANT-A",
    itemId: "RAW-2",
    availableQuantity: 2
  });

  createOrder(engine);

  transition(engine, "WO-100", STATES.PLANNED, "production_planner", 1);

  assert.throws(
    () => transition(
      engine,
      "WO-100",
      STATES.MATERIALS_RESERVED,
      "production_planner",
      2,
      {
        reservations: [
          { itemId: "RAW-1", quantity: 5 },
          { itemId: "RAW-2", quantity: 5 }
        ]
      }
    ),
    error => error.code === "INSUFFICIENT_MATERIAL"
  );

  assert.equal(
    engine.getMaterial("TENANT-A", "RAW-1").reservedQuantity,
    0
  );

  assert.equal(
    engine.getMaterial("TENANT-A", "RAW-2").reservedQuantity,
    0
  );

  assert.equal(
    engine.getOrder("TENANT-A", "WO-100").status,
    STATES.PLANNED
  );
});

test("competing work orders cannot over-reserve shared material", () => {
  const engine = createEngine();

  engine.registerMaterial({
    tenantId: "TENANT-A",
    itemId: "RAW-1",
    availableQuantity: 15
  });

  createOrder(engine, { orderId: "WO-1" });
  createOrder(engine, { orderId: "WO-2" });

  transition(engine, "WO-1", STATES.PLANNED, "production_planner", 1);
  transition(engine, "WO-2", STATES.PLANNED, "production_planner", 1);

  transition(
    engine,
    "WO-1",
    STATES.MATERIALS_RESERVED,
    "production_planner",
    2,
    { reservations: [{ itemId: "RAW-1", quantity: 10 }] }
  );

  assert.throws(
    () => transition(
      engine,
      "WO-2",
      STATES.MATERIALS_RESERVED,
      "production_planner",
      2,
      { reservations: [{ itemId: "RAW-1", quantity: 10 }] }
    ),
    error => error.code === "INSUFFICIENT_MATERIAL"
  );

  const stock = engine.getMaterial("TENANT-A", "RAW-1");

  assert.equal(stock.reservedQuantity, 10);
  assert.equal(stock.availableQuantity - stock.reservedQuantity, 5);
});

test("reservations are released when order is cancelled", () => {
  const engine = createEngine();

  engine.registerMaterial({
    tenantId: "TENANT-A",
    itemId: "RAW-1",
    availableQuantity: 20
  });

  createOrder(engine);

  transition(engine, "WO-100", STATES.PLANNED, "production_planner", 1);

  transition(
    engine,
    "WO-100",
    STATES.MATERIALS_RESERVED,
    "production_planner",
    2,
    { reservations: [{ itemId: "RAW-1", quantity: 8 }] }
  );

  transition(
    engine,
    "WO-100",
    STATES.CANCELLED,
    "production_planner",
    3
  );

  assert.equal(
    engine.getMaterial("TENANT-A", "RAW-1").reservedQuantity,
    0
  );
});

test("failed quality inspection sends order to rework", () => {
  const engine = createEngine();
  prepareReleasedOrder(engine);

  transition(engine, "WO-100", STATES.IN_PROGRESS, "production_operator", 4);

  transition(
    engine,
    "WO-100",
    STATES.QUALITY_PENDING,
    "production_operator",
    5,
    { completedQuantity: 8 }
  );

  const result = transition(
    engine,
    "WO-100",
    STATES.REWORK,
    "quality_inspector",
    6,
    {
      inspectionId: "QI-FAIL-1",
      passed: false
    }
  );

  assert.equal(result.order.status, STATES.REWORK);
  assert.equal(result.order.quality.passed, false);
});

test("tenant cannot access another tenant's work order", () => {
  const engine = createEngine();
  createOrder(engine);

  assert.throws(
    () => engine.getOrder("TENANT-B", "WO-100"),
    error => error.code === "WORK_ORDER_NOT_FOUND"
  );
});

test("tenant cannot reserve another tenant's material", () => {
  const engine = createEngine();

  engine.registerMaterial({
    tenantId: "TENANT-A",
    itemId: "RAW-1",
    availableQuantity: 100
  });

  createOrder(engine, { tenantId: "TENANT-B" });

  transition(
    engine,
    "WO-100",
    STATES.PLANNED,
    "production_planner",
    1,
    {},
    { tenantId: "TENANT-B" }
  );

  assert.throws(
    () => transition(
      engine,
      "WO-100",
      STATES.MATERIALS_RESERVED,
      "production_planner",
      2,
      { reservations: [{ itemId: "RAW-1", quantity: 5 }] },
      { tenantId: "TENANT-B" }
    ),
    error => error.code === "MATERIAL_NOT_FOUND"
  );
});

test("quality approval requires a passing inspection", () => {
  const engine = createEngine();
  prepareReleasedOrder(engine);

  transition(engine, "WO-100", STATES.IN_PROGRESS, "production_operator", 4);

  transition(
    engine,
    "WO-100",
    STATES.QUALITY_PENDING,
    "production_operator",
    5,
    { completedQuantity: 10 }
  );

  assert.throws(
    () => transition(
      engine,
      "WO-100",
      STATES.COMPLETED,
      "quality_inspector",
      6,
      {
        inspectionId: "QI-FAIL",
        passed: false
      }
    ),
    error => error.code === "QUALITY_NOT_PASSED"
  );
});

test("event history records state transitions in version order", () => {
  const engine = createEngine();

  createOrder(engine);
  transition(engine, "WO-100", STATES.PLANNED, "production_planner", 1);

  const events = engine.listEvents("TENANT-A", "WO-100");

  assert.equal(events.length, 2);
  assert.equal(events[0].toState, STATES.DRAFT);
  assert.equal(events[1].fromState, STATES.DRAFT);
  assert.equal(events[1].toState, STATES.PLANNED);
  assert.deepEqual(
    events.map(event => event.version),
    [1, 2]
  );
});

test("invalid work order quantity is rejected", () => {
  const engine = createEngine();

  assert.throws(
    () => createOrder(engine, { quantity: -5 }),
    error => error.code === "VALIDATION_ERROR"
  );
});