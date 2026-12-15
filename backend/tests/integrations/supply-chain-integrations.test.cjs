"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  SupplyChainIntegrationEngine,
  IntegrationError,
  signature
} = require("../../src/integrations/supply-chain-integrations.cjs");

const SECRET = "sandbox-provider-secret-2026";
const TENANT = "tenant-alpha";

function createHarness(options = {}) {
  let now = 100000;

  const engine = new SupplyChainIntegrationEngine({
    clock: () => now,
    maxAttempts: options.maxAttempts ?? 3,
    baseDelayMs: options.baseDelayMs ?? 1000,
    maxDelayMs: options.maxDelayMs ?? 10000
  });

  let sendCount = 0;
  let behavior = options.behavior || (async () => ({
    accepted: true
  }));

  engine.registerProvider({
    tenantId: TENANT,
    provider: "erp",
    secret: SECRET,
    adapter: {
      send: async message => {
        sendCount += 1;
        return behavior(message, sendCount);
      }
    }
  });

  return {
    engine,
    advance: milliseconds => {
      now += milliseconds;
    },
    getSendCount: () => sendCount,
    setBehavior: next => {
      behavior = next;
    }
  };
}

function outbound(engine, overrides = {}) {
  return engine.enqueueOutbound({
    tenantId: TENANT,
    provider: "erp",
    eventType: "purchase_order.created",
    idempotencyKey: "po-1001",
    payload: {
      purchaseOrderId: "PO-1001",
      supplierId: "SUP-10",
      total: 2500
    },
    ...overrides
  });
}

test("registers supported sandbox provider", () => {
  const { engine } = createHarness();

  assert.equal(engine.health().providersRegistered, 1);
});

test("rejects unsupported providers", () => {
  const { engine } = createHarness();

  assert.throws(
    () => engine.registerProvider({
      tenantId: TENANT,
      provider: "unknown",
      secret: SECRET,
      adapter: { send: async () => ({}) }
    }),
    error => error.code === "UNSUPPORTED_PROVIDER"
  );
});

test("rejects weak provider secrets", () => {
  const { engine } = createHarness();

  assert.throws(
    () => engine.registerProvider({
      tenantId: TENANT,
      provider: "wms",
      secret: "short",
      adapter: { send: async () => ({}) }
    }),
    error => error.code === "WEAK_SECRET"
  );
});

test("queues outbound event with tenant and provider metadata", () => {
  const { engine } = createHarness();

  const message = outbound(engine);

  assert.equal(message.status, "queued");
  assert.equal(message.direction, "outbound");
  assert.equal(message.provider, "erp");
  assert.equal(message.tenantId, TENANT);
  assert.equal(message.attempts, 0);
});

test("outbound idempotency prevents duplicate messages", () => {
  const { engine } = createHarness();

  const first = outbound(engine);
  const second = outbound(engine);

  assert.equal(first.id, second.id);
  assert.equal(engine.health().messages, 1);
});

test("outbound idempotency rejects conflicting payload", () => {
  const { engine } = createHarness();

  outbound(engine);

  assert.throws(
    () => outbound(engine, {
      payload: { purchaseOrderId: "PO-CHANGED" }
    }),
    error => error.code === "IDEMPOTENCY_CONFLICT"
  );
});

test("rejects non-object and oversized payloads", () => {
  const { engine } = createHarness();

  assert.throws(
    () => outbound(engine, { payload: [] }),
    error => error.code === "INVALID_PAYLOAD"
  );

  assert.throws(
    () => outbound(engine, {
      payload: { data: "x".repeat(1024 * 1024 + 10) }
    }),
    error => error.code === "PAYLOAD_TOO_LARGE"
  );
});

test("successful outbound delivery is recorded", async () => {
  const { engine, getSendCount } = createHarness();

  const message = outbound(engine);
  const result = await engine.processMessage(TENANT, message.id);

  assert.equal(result.status, "delivered");
  assert.equal(result.attempts, 1);
  assert.equal(getSendCount(), 1);
  assert.ok(result.deliveredAt);
});

test("failed delivery schedules exponential retry", async () => {
  const { engine, advance } = createHarness({
    behavior: async () => {
      throw new Error("Temporary ERP outage");
    }
  });

  const message = outbound(engine);
  const first = await engine.processMessage(TENANT, message.id);

  assert.equal(first.status, "retry_wait");
  assert.equal(first.attempts, 1);
  assert.equal(first.nextAttemptAt, 101000);

  advance(1000);

  const second = await engine.processMessage(TENANT, message.id);

  assert.equal(second.status, "retry_wait");
  assert.equal(second.attempts, 2);
  assert.equal(second.nextAttemptAt, 103000);
});

test("message cannot retry before its scheduled time", async () => {
  const { engine } = createHarness({
    behavior: async () => {
      throw new Error("Temporary failure");
    }
  });

  const message = outbound(engine);
  await engine.processMessage(TENANT, message.id);

  const result = await engine.processMessage(TENANT, message.id);

  assert.equal(result.status, "retry_wait");
  assert.equal(result.attempts, 1);
});

test("exhausted retries move message to dead-letter queue", async () => {
  const { engine, advance } = createHarness({
    maxAttempts: 2,
    behavior: async () => {
      throw new Error("Permanent provider outage");
    }
  });

  const message = outbound(engine);

  const first = await engine.processMessage(TENANT, message.id);
  assert.equal(first.status, "retry_wait");

  advance(1000);

  const second = await engine.processMessage(TENANT, message.id);

  assert.equal(second.status, "dead_letter");
  assert.equal(second.attempts, 2);
  assert.equal(engine.getDeadLetters(TENANT).length, 1);
});

test("manual dead-letter retry resets delivery attempts", async () => {
  const { engine, advance, setBehavior } = createHarness({
    maxAttempts: 1,
    behavior: async () => {
      throw new Error("Provider unavailable");
    }
  });

  const message = outbound(engine);

  await engine.processMessage(TENANT, message.id);

  assert.equal(
    engine.getMessage(TENANT, message.id).status,
    "dead_letter"
  );

  setBehavior(async () => ({ accepted: true }));
  const reset = engine.retryDeadLetter(TENANT, message.id);

  assert.equal(reset.status, "queued");
  assert.equal(reset.attempts, 0);
  assert.equal(engine.getDeadLetters(TENANT).length, 0);

  advance(0);

  const delivered = await engine.processMessage(TENANT, message.id);

  assert.equal(delivered.status, "delivered");
  assert.equal(delivered.attempts, 1);
});

test("inbound event accepts a valid HMAC signature", () => {
  const { engine } = createHarness();

  const payload = {
    goodsReceiptId: "GR-100",
    purchaseOrderId: "PO-1001",
    acceptedQuantity: 20
  };

  const result = engine.receiveInbound({
    tenantId: TENANT,
    provider: "erp",
    eventType: "goods_receipt.confirmed",
    idempotencyKey: "gr-100",
    payload,
    signature: signature(SECRET, JSON.stringify(payload))
  });

  assert.equal(result.duplicate, false);
  assert.equal(result.message.status, "delivered");
  assert.equal(result.message.direction, "inbound");
});

test("inbound event rejects invalid signature", () => {
  const { engine } = createHarness();

  assert.throws(
    () => engine.receiveInbound({
      tenantId: TENANT,
      provider: "erp",
      eventType: "inventory.updated",
      idempotencyKey: "inv-1",
      payload: { sku: "RM-01", quantity: 10 },
      signature: "invalid"
    }),
    error => error.code === "INVALID_SIGNATURE"
  );
});

test("inbound idempotency prevents duplicate delivery", () => {
  const { engine } = createHarness();

  const payload = { sku: "RM-01", quantity: 10 };
  const suppliedSignature = signature(
    SECRET,
    JSON.stringify(payload)
  );

  const input = {
    tenantId: TENANT,
    provider: "erp",
    eventType: "inventory.updated",
    idempotencyKey: "inv-100",
    payload,
    signature: suppliedSignature
  };

  const first = engine.receiveInbound(input);
  const second = engine.receiveInbound(input);

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(first.message.id, second.message.id);
  assert.equal(engine.health().messages, 1);
});

test("inbound idempotency rejects conflicting content", () => {
  const { engine } = createHarness();

  const firstPayload = { sku: "RM-01", quantity: 10 };

  engine.receiveInbound({
    tenantId: TENANT,
    provider: "erp",
    eventType: "inventory.updated",
    idempotencyKey: "inv-101",
    payload: firstPayload,
    signature: signature(SECRET, JSON.stringify(firstPayload))
  });

  const changedPayload = { sku: "RM-01", quantity: 999 };

  assert.throws(
    () => engine.receiveInbound({
      tenantId: TENANT,
      provider: "erp",
      eventType: "inventory.updated",
      idempotencyKey: "inv-101",
      payload: changedPayload,
      signature: signature(SECRET, JSON.stringify(changedPayload))
    }),
    error => error.code === "IDEMPOTENCY_CONFLICT"
  );
});

test("tenant cannot retrieve another tenant's message", () => {
  const { engine } = createHarness();

  const message = outbound(engine);

  assert.throws(
    () => engine.getMessage("tenant-beta", message.id),
    error => error.code === "MESSAGE_NOT_FOUND"
  );
});

test("tenant message listing does not expose another tenant", () => {
  const { engine } = createHarness();

  outbound(engine);

  assert.equal(engine.listMessages("tenant-beta").length, 0);
  assert.equal(engine.listMessages(TENANT).length, 1);
});

test("tenant cannot access another tenant's provider registration", () => {
  const { engine } = createHarness();

  assert.throws(
    () => engine.enqueueOutbound({
      tenantId: "tenant-beta",
      provider: "erp",
      eventType: "purchase_order.created",
      idempotencyKey: "other-tenant-key",
      payload: { purchaseOrderId: "PO-200" }
    }),
    error => error.code === "PROVIDER_NOT_FOUND"
  );
});

test("processDue only processes due outbound messages", async () => {
  const { engine, advance, getSendCount } = createHarness({
    behavior: async () => {
      throw new Error("Temporary failure");
    }
  });

  const message = outbound(engine);

  await engine.processMessage(TENANT, message.id);

  const early = await engine.processDue(TENANT);

  assert.equal(early.length, 0);

  advance(1000);

  const due = await engine.processDue(TENANT);

  assert.equal(due.length, 1);
  assert.equal(due[0].attempts, 2);
  assert.equal(getSendCount(), 2);
});

test("audit history records queue, attempt and delivery", async () => {
  const { engine } = createHarness();

  const message = outbound(engine);
  await engine.processMessage(TENANT, message.id);

  const actions = engine.getAudit(TENANT).map(item => item.action);

  assert.ok(actions.includes("outbound_queued"));
  assert.ok(actions.includes("outbound_attempt_started"));
  assert.ok(actions.includes("outbound_delivered"));
});

test("processing limits are validated", async () => {
  const { engine } = createHarness();

  await assert.rejects(
    () => engine.processDue(TENANT, { limit: 0 }),
    error => error.code === "INVALID_LIMIT"
  );
});

test("health reports integration message states", async () => {
  const { engine } = createHarness();

  const message = outbound(engine);
  await engine.processMessage(TENANT, message.id);

  const health = engine.health();

  assert.equal(health.status, "healthy");
  assert.equal(health.messages, 1);
  assert.equal(health.counts.delivered, 1);
});

test("invalid retry configuration is rejected", () => {
  assert.throws(
    () => new SupplyChainIntegrationEngine({
      maxAttempts: 0
    }),
    error => error.code === "INVALID_CONFIGURATION"
  );
});