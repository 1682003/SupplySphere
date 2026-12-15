"use strict";

const crypto = require("node:crypto");

class ManufacturingError extends Error {
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = "ManufacturingError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

function text(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new ManufacturingError("INVALID_INPUT", `${field} is required.`);
  }
  return value.trim();
}

function quantity(value, field) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new ManufacturingError("INVALID_QUANTITY", `${field} must be positive.`);
  }
  return value;
}

function clone(value) {
  return structuredClone(value);
}

class ManufacturingExecutionEngine {
  constructor() {
    this.stock = new Map();
    this.orders = new Map();
    this.batches = new Map();
    this.ledger = [];
    this.idempotency = new Map();
  }

  stockKey(tenantId, itemId, warehouseId, lotId) {
    return [tenantId, itemId, warehouseId, lotId].join(":");
  }

  registerStock(input) {
    const tenantId = text(input.tenantId, "tenantId");
    const itemId = text(input.itemId, "itemId");
    const warehouseId = text(input.warehouseId, "warehouseId");
    const lotId = text(input.lotId, "lotId");
    const available = quantity(input.quantity, "quantity");
    const key = this.stockKey(tenantId, itemId, warehouseId, lotId);

    if (this.stock.has(key)) {
      throw new ManufacturingError("STOCK_EXISTS", "Stock lot already registered.", 409);
    }

    const record = {
      tenantId, itemId, warehouseId, lotId,
      available, reserved: 0, version: 1
    };

    this.stock.set(key, record);
    this.appendLedger({
      tenantId, itemId, warehouseId, lotId,
      type: "opening_stock", quantity: available
    });

    return clone(record);
  }

  createOrder(input) {
    const tenantId = text(input.tenantId, "tenantId");
    const orderId = text(input.orderId, "orderId");
    const outputItemId = text(input.outputItemId, "outputItemId");
    const plannedOutput = quantity(input.plannedOutput, "plannedOutput");

    if (!Array.isArray(input.materials) || input.materials.length === 0) {
      throw new ManufacturingError("INVALID_BOM", "At least one BOM material is required.");
    }

    const materials = input.materials.map((entry) => ({
      itemId: text(entry.itemId, "material.itemId"),
      warehouseId: text(entry.warehouseId, "material.warehouseId"),
      lotId: text(entry.lotId, "material.lotId"),
      required: quantity(entry.required, "material.required"),
      consumed: 0
    }));

    const key = `${tenantId}:${orderId}`;
    if (this.orders.has(key)) {
      throw new ManufacturingError("ORDER_EXISTS", "Work order already exists.", 409);
    }

    const order = {
      tenantId, orderId, outputItemId, plannedOutput,
      materials, status: "planned", version: 1,
      batchIds: []
    };

    this.orders.set(key, order);
    return clone(order);
  }

  getOrder(tenantId, orderId) {
    const order = this.orders.get(`${text(tenantId, "tenantId")}:${text(orderId, "orderId")}`);
    if (!order) throw new ManufacturingError("ORDER_NOT_FOUND", "Work order not found.", 404);
    return clone(order);
  }

  getStock(tenantId, itemId, warehouseId, lotId) {
    const record = this.stock.get(this.stockKey(
      text(tenantId, "tenantId"),
      text(itemId, "itemId"),
      text(warehouseId, "warehouseId"),
      text(lotId, "lotId")
    ));
    if (!record) throw new ManufacturingError("STOCK_NOT_FOUND", "Stock lot not found.", 404);
    return clone(record);
  }

  executeIdempotent(tenantId, key, payload, action) {
    key = text(key, "idempotencyKey");
    const identity = `${tenantId}:${key}`;
    const fingerprint = crypto.createHash("sha256")
      .update(JSON.stringify(payload)).digest("hex");

    const previous = this.idempotency.get(identity);
    if (previous) {
      if (previous.fingerprint !== fingerprint) {
        throw new ManufacturingError("IDEMPOTENCY_CONFLICT", "Idempotency key reused with different input.", 409);
      }
      return clone(previous.result);
    }

    const result = action();
    this.idempotency.set(identity, { fingerprint, result: clone(result) });
    return clone(result);
  }

  reserveMaterials(input) {
    const tenantId = text(input.tenantId, "tenantId");
    const orderId = text(input.orderId, "orderId");

    return this.executeIdempotent(tenantId, input.idempotencyKey, {
      operation: "reserve", orderId, expectedVersion: input.expectedVersion
    }, () => {
      const order = this.requireOrder(tenantId, orderId);
      this.checkVersion(order, input.expectedVersion);

      if (order.status !== "planned") {
        throw new ManufacturingError("INVALID_STATE", "Only planned orders can reserve materials.", 409);
      }

      const records = order.materials.map((material) => {
        const key = this.stockKey(tenantId, material.itemId, material.warehouseId, material.lotId);
        const stock = this.stock.get(key);
        if (!stock || stock.available - stock.reserved < material.required) {
          throw new ManufacturingError("INSUFFICIENT_STOCK", `Insufficient stock for ${material.itemId}.`, 409);
        }
        return { stock, material };
      });

      for (const entry of records) {
        entry.stock.reserved += entry.material.required;
        entry.stock.version++;
      }

      order.status = "reserved";
      order.version++;
      return order;
    });
  }

  startProduction(input) {
    const tenantId = text(input.tenantId, "tenantId");
    return this.executeIdempotent(tenantId, input.idempotencyKey, {
      operation: "start", orderId: input.orderId,
      expectedVersion: input.expectedVersion
    }, () => {
      const order = this.requireOrder(tenantId, input.orderId);
      this.checkVersion(order, input.expectedVersion);
      if (order.status !== "reserved") {
        throw new ManufacturingError("INVALID_STATE", "Materials must be reserved before production.", 409);
      }
      order.status = "in_progress";
      order.version++;
      return order;
    });
  }

  consumeMaterials(input) {
    const tenantId = text(input.tenantId, "tenantId");
    return this.executeIdempotent(tenantId, input.idempotencyKey, {
      operation: "consume", orderId: input.orderId,
      expectedVersion: input.expectedVersion
    }, () => {
      const order = this.requireOrder(tenantId, input.orderId);
      this.checkVersion(order, input.expectedVersion);
      if (order.status !== "in_progress") {
        throw new ManufacturingError("INVALID_STATE", "Order must be in production.", 409);
      }

      const pending = order.materials.map((material) => {
        const remaining = material.required - material.consumed;
        const key = this.stockKey(tenantId, material.itemId, material.warehouseId, material.lotId);
        const stock = this.stock.get(key);
        if (!stock || stock.reserved < remaining || stock.available < remaining) {
          throw new ManufacturingError("RESERVATION_MISMATCH", "Material reservation is insufficient.", 409);
        }
        return { material, stock, amount: remaining };
      });

      for (const entry of pending) {
        entry.stock.available -= entry.amount;
        entry.stock.reserved -= entry.amount;
        entry.stock.version++;
        entry.material.consumed += entry.amount;
        this.appendLedger({
          tenantId, itemId: entry.material.itemId,
          warehouseId: entry.material.warehouseId,
          lotId: entry.material.lotId,
          type: "material_consumption",
          quantity: -entry.amount,
          orderId: order.orderId
        });
      }

      order.status = "materials_consumed";
      order.version++;
      return order;
    });
  }

  recordOutput(input) {
    const tenantId = text(input.tenantId, "tenantId");
    return this.executeIdempotent(tenantId, input.idempotencyKey, {
      operation: "output", orderId: input.orderId,
      batchId: input.batchId, quantity: input.quantity,
      expectedVersion: input.expectedVersion
    }, () => {
      const order = this.requireOrder(tenantId, input.orderId);
      this.checkVersion(order, input.expectedVersion);
      if (order.status !== "materials_consumed") {
        throw new ManufacturingError("INVALID_STATE", "Materials must be consumed before output receipt.", 409);
      }

      const outputQuantity = quantity(input.quantity, "quantity");
      const batchId = text(input.batchId, "batchId");
      const batchKey = `${tenantId}:${batchId}`;

      if (outputQuantity > order.plannedOutput) {
        throw new ManufacturingError("OUTPUT_EXCEEDED", "Output exceeds planned production.", 409);
      }
      if (this.batches.has(batchKey)) {
        throw new ManufacturingError("BATCH_EXISTS", "Batch already exists.", 409);
      }

      const batch = {
        tenantId, batchId, orderId: order.orderId,
        itemId: order.outputItemId,
        quantity: outputQuantity,
        remaining: outputQuantity,
        status: "quality_hold",
        sourceMaterials: order.materials.map((m) => ({
          itemId: m.itemId, lotId: m.lotId, consumed: m.consumed
        }))
      };

      this.batches.set(batchKey, batch);
      order.batchIds.push(batchId);
      order.status = "quality_pending";
      order.version++;

      this.appendLedger({
        tenantId, itemId: order.outputItemId,
        type: "production_output_on_hold",
        quantity: outputQuantity, orderId: order.orderId, batchId
      });

      return batch;
    });
  }

  inspectBatch(input) {
    const tenantId = text(input.tenantId, "tenantId");
    return this.executeIdempotent(tenantId, input.idempotencyKey, {
      operation: "inspection", batchId: input.batchId,
      decision: input.decision
    }, () => {
      const batch = this.requireBatch(tenantId, input.batchId);
      if (batch.status !== "quality_hold") {
        throw new ManufacturingError("INVALID_STATE", "Batch is not awaiting quality inspection.", 409);
      }

      if (!["passed", "rejected"].includes(input.decision)) {
        throw new ManufacturingError("INVALID_DECISION", "Decision must be passed or rejected.");
      }

      batch.status = input.decision === "passed" ? "released" : "rejected";

      if (batch.status === "released") {
        this.appendLedger({
          tenantId, itemId: batch.itemId,
          type: "finished_goods_receipt",
          quantity: batch.quantity,
          orderId: batch.orderId, batchId: batch.batchId
        });
      }

      const order = this.requireOrder(tenantId, batch.orderId);
      if (input.decision === "rejected") order.status = "quality_rejected";
      else if (order.batchIds.every((id) => this.requireBatch(tenantId, id).status === "released")) {
        order.status = "completed";
      }

      order.version++;
      return batch;
    });
  }

  dispatch(input) {
    const tenantId = text(input.tenantId, "tenantId");
    return this.executeIdempotent(tenantId, input.idempotencyKey, {
      operation: "dispatch", batchId: input.batchId,
      quantity: input.quantity
    }, () => {
      const batch = this.requireBatch(tenantId, input.batchId);
      if (batch.status !== "released") {
        throw new ManufacturingError("QUALITY_HOLD", "Only quality-released batches can be dispatched.", 409);
      }

      const amount = quantity(input.quantity, "quantity");
      if (amount > batch.remaining) {
        throw new ManufacturingError("INSUFFICIENT_FINISHED_GOODS", "Dispatch exceeds available batch quantity.", 409);
      }

      batch.remaining -= amount;
      if (batch.remaining === 0) batch.status = "dispatched";

      this.appendLedger({
        tenantId, itemId: batch.itemId,
        type: "dispatch", quantity: -amount,
        orderId: batch.orderId, batchId: batch.batchId
      });

      return batch;
    });
  }

  getBatch(tenantId, batchId) {
    return clone(this.requireBatch(tenantId, batchId));
  }

  listLedger(tenantId) {
    tenantId = text(tenantId, "tenantId");
    return clone(this.ledger.filter((entry) => entry.tenantId === tenantId));
  }

  requireOrder(tenantId, orderId) {
    const order = this.orders.get(`${tenantId}:${orderId}`);
    if (!order) throw new ManufacturingError("ORDER_NOT_FOUND", "Work order not found.", 404);
    return order;
  }

  requireBatch(tenantId, batchId) {
    const batch = this.batches.get(`${tenantId}:${batchId}`);
    if (!batch) throw new ManufacturingError("BATCH_NOT_FOUND", "Batch not found.", 404);
    return batch;
  }

  checkVersion(order, expectedVersion) {
    if (!Number.isInteger(expectedVersion) || expectedVersion !== order.version) {
      throw new ManufacturingError("VERSION_CONFLICT", "Work order version is stale.", 409);
    }
  }

  appendLedger(entry) {
    this.ledger.push({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...entry
    });
  }
}

module.exports = { ManufacturingExecutionEngine, ManufacturingError };