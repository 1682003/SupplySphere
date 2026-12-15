"use strict";

const crypto = require("node:crypto");

const STATES = Object.freeze({
  DRAFT: "draft",
  PLANNED: "planned",
  MATERIALS_RESERVED: "materials_reserved",
  RELEASED: "released",
  IN_PROGRESS: "in_progress",
  QUALITY_PENDING: "quality_pending",
  REWORK: "rework",
  COMPLETED: "completed",
  BLOCKED: "blocked",
  CANCELLED: "cancelled"
});

const TRANSITIONS = Object.freeze({
  draft: ["planned", "cancelled"],
  planned: ["materials_reserved", "blocked", "cancelled"],
  materials_reserved: ["released", "blocked", "cancelled"],
  released: ["in_progress", "blocked", "cancelled"],
  in_progress: ["quality_pending", "blocked"],
  quality_pending: ["completed", "rework", "blocked"],
  rework: ["in_progress", "quality_pending", "blocked"],
  blocked: ["planned", "materials_reserved", "released", "cancelled"],
  completed: [],
  cancelled: []
});

const ROLE_TRANSITIONS = Object.freeze({
  production_planner: [
    "planned",
    "materials_reserved",
    "blocked",
    "cancelled"
  ],
  warehouse_operator: [
    "materials_reserved",
    "released"
  ],
  production_operator: [
    "in_progress",
    "quality_pending",
    "blocked"
  ],
  quality_inspector: [
    "completed",
    "rework",
    "blocked"
  ],
  tenant_admin: Object.values(STATES)
});

class WorkflowError extends Error {
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = "WorkflowError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new WorkflowError(
      "VALIDATION_ERROR",
      `${field} must be a non-empty string.`
    );
  }

  return value.trim();
}

function positiveNumber(value, field, allowZero = false) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    (allowZero ? value < 0 : value <= 0)
  ) {
    throw new WorkflowError(
      "VALIDATION_ERROR",
      `${field} must be a valid ${allowZero ? "non-negative" : "positive"} number.`
    );
  }

  return value;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

class ProductionWorkflowEngine {
  constructor(options = {}) {
    this.orders = new Map();
    this.materials = new Map();
    this.events = [];
    this.idempotency = new Map();
    this.sequence = 0;
    this.clock = options.clock || (() => new Date().toISOString());
  }

  registerMaterial({ tenantId, itemId, availableQuantity }) {
    tenantId = requiredText(tenantId, "tenantId");
    itemId = requiredText(itemId, "itemId");
    availableQuantity = positiveNumber(
      availableQuantity,
      "availableQuantity",
      true
    );

    const key = `${tenantId}:${itemId}`;

    if (this.materials.has(key)) {
      throw new WorkflowError(
        "MATERIAL_ALREADY_REGISTERED",
        "Material inventory is already registered."
      );
    }

    this.materials.set(key, {
      tenantId,
      itemId,
      availableQuantity,
      reservedQuantity: 0,
      version: 1
    });

    return this.getMaterial(tenantId, itemId);
  }

  getMaterial(tenantId, itemId) {
    const material = this.materials.get(`${tenantId}:${itemId}`);

    if (!material || material.tenantId !== tenantId) {
      throw new WorkflowError(
        "MATERIAL_NOT_FOUND",
        "Material was not found.",
        404
      );
    }

    return clone(material);
  }

  createOrder(input) {
    const tenantId = requiredText(input.tenantId, "tenantId");
    const orderId = requiredText(input.orderId, "orderId");
    const itemId = requiredText(input.itemId, "itemId");
    const quantity = positiveNumber(input.quantity, "quantity");

    const key = `${tenantId}:${orderId}`;

    if (this.orders.has(key)) {
      throw new WorkflowError(
        "ORDER_ALREADY_EXISTS",
        "Work order already exists.",
        409
      );
    }

    const order = {
      tenantId,
      orderId,
      itemId,
      quantity,
      status: STATES.DRAFT,
      version: 1,
      reservations: [],
      completedQuantity: 0,
      quality: null,
      createdAt: this.clock(),
      updatedAt: this.clock()
    };

    this.orders.set(key, order);

    this.appendEvent({
      tenantId,
      orderId,
      eventType: "work_order.created",
      fromState: null,
      toState: STATES.DRAFT,
      actorId: input.actorId || "system",
      role: input.role || "tenant_admin",
      version: 1,
      metadata: {
        itemId,
        quantity
      }
    });

    return clone(order);
  }

  getOrder(tenantId, orderId) {
    const order = this.orders.get(`${tenantId}:${orderId}`);

    if (!order || order.tenantId !== tenantId) {
      throw new WorkflowError(
        "WORK_ORDER_NOT_FOUND",
        "Work order was not found.",
        404
      );
    }

    return clone(order);
  }

  listEvents(tenantId, orderId) {
    this.getOrder(tenantId, orderId);

    return clone(
      this.events.filter(
        event =>
          event.tenantId === tenantId &&
          event.orderId === orderId
      )
    );
  }

  transition(input) {
    const tenantId = requiredText(input.tenantId, "tenantId");
    const orderId = requiredText(input.orderId, "orderId");
    const targetState = requiredText(input.targetState, "targetState");
    const actorId = requiredText(input.actorId, "actorId");
    const role = requiredText(input.role, "role");
    const idempotencyKey = requiredText(
      input.idempotencyKey,
      "idempotencyKey"
    );

    const fingerprint = JSON.stringify({
      tenantId,
      orderId,
      targetState,
      actorId,
      role,
      expectedVersion: input.expectedVersion,
      metadata: input.metadata || {}
    });

    const previous = this.idempotency.get(
      `${tenantId}:${idempotencyKey}`
    );

    if (previous) {
      if (previous.fingerprint !== fingerprint) {
        throw new WorkflowError(
          "IDEMPOTENCY_CONFLICT",
          "Idempotency key was previously used for a different request.",
          409
        );
      }

      return clone(previous.result);
    }

    const orderKey = `${tenantId}:${orderId}`;
    const order = this.orders.get(orderKey);

    if (!order || order.tenantId !== tenantId) {
      throw new WorkflowError(
        "WORK_ORDER_NOT_FOUND",
        "Work order was not found.",
        404
      );
    }

    if (
      !Number.isInteger(input.expectedVersion) ||
      input.expectedVersion !== order.version
    ) {
      throw new WorkflowError(
        "VERSION_CONFLICT",
        "Work order version is stale. Reload before retrying.",
        409
      );
    }

    const permittedTargets = ROLE_TRANSITIONS[role];

    if (!permittedTargets || !permittedTargets.includes(targetState)) {
      throw new WorkflowError(
        "FORBIDDEN_TRANSITION",
        "Role is not permitted to perform this transition.",
        403
      );
    }

    const allowedTargets = TRANSITIONS[order.status];

    if (!allowedTargets || !allowedTargets.includes(targetState)) {
      throw new WorkflowError(
        "INVALID_TRANSITION",
        `Transition from ${order.status} to ${targetState} is not allowed.`,
        409
      );
    }

    const fromState = order.status;
    const metadata = input.metadata || {};

    if (targetState === STATES.MATERIALS_RESERVED) {
      this.reserveMaterials(order, metadata.reservations);
    }

    if (targetState === STATES.RELEASED) {
      if (!order.reservations.length) {
        throw new WorkflowError(
          "MATERIALS_NOT_RESERVED",
          "Materials must be reserved before releasing a work order.",
          409
        );
      }
    }

    if (targetState === STATES.IN_PROGRESS) {
      if (order.status !== STATES.RELEASED && order.status !== STATES.REWORK) {
        throw new WorkflowError(
          "ORDER_NOT_RELEASED",
          "Only released or rework orders can enter production.",
          409
        );
      }
    }

    if (targetState === STATES.QUALITY_PENDING) {
      const completedQuantity = positiveNumber(
        metadata.completedQuantity,
        "completedQuantity"
      );

      if (completedQuantity > order.quantity) {
        throw new WorkflowError(
          "COMPLETION_EXCEEDS_ORDER",
          "Completed quantity cannot exceed work order quantity."
        );
      }

      order.completedQuantity = completedQuantity;
    }

    if (targetState === STATES.COMPLETED) {
      if (order.completedQuantity <= 0) {
        throw new WorkflowError(
          "NO_COMPLETED_QUANTITY",
          "A work order needs completed production quantity before quality approval.",
          409
        );
      }

      if (!metadata.inspectionId) {
        throw new WorkflowError(
          "INSPECTION_REQUIRED",
          "A quality inspection reference is required.",
          400
        );
      }

      if (metadata.passed !== true) {
        throw new WorkflowError(
          "QUALITY_NOT_PASSED",
          "Only passed quality inspections can complete a work order.",
          409
        );
      }

      order.quality = {
        inspectionId: requiredText(metadata.inspectionId, "inspectionId"),
        passed: true
      };

      this.releaseUnusedReservations(order);
    }

    if (targetState === STATES.REWORK) {
      if (metadata.passed !== false) {
        throw new WorkflowError(
          "REWORK_REQUIRES_FAILURE",
          "Rework requires an explicitly failed inspection."
        );
      }

      order.quality = {
        inspectionId: requiredText(metadata.inspectionId, "inspectionId"),
        passed: false
      };
    }

    if (targetState === STATES.CANCELLED) {
      this.releaseUnusedReservations(order);
    }

    order.status = targetState;
    order.version += 1;
    order.updatedAt = this.clock();

    const event = this.appendEvent({
      tenantId,
      orderId,
      eventType: "work_order.transitioned",
      fromState,
      toState: targetState,
      actorId,
      role,
      version: order.version,
      metadata
    });

    const result = {
      order: clone(order),
      event: clone(event)
    };

    this.idempotency.set(`${tenantId}:${idempotencyKey}`, {
      fingerprint,
      result: clone(result)
    });

    return result;
  }

  reserveMaterials(order, requestedReservations) {
    if (!Array.isArray(requestedReservations) || !requestedReservations.length) {
      throw new WorkflowError(
        "RESERVATIONS_REQUIRED",
        "At least one material reservation is required."
      );
    }

    if (order.reservations.length) {
      throw new WorkflowError(
        "RESERVATIONS_ALREADY_EXIST",
        "Work order already has material reservations.",
        409
      );
    }

    const normalized = requestedReservations.map(item => ({
      itemId: requiredText(item.itemId, "reservation.itemId"),
      quantity: positiveNumber(item.quantity, "reservation.quantity")
    }));

    const totals = new Map();

    for (const item of normalized) {
      totals.set(
        item.itemId,
        (totals.get(item.itemId) || 0) + item.quantity
      );
    }

    const materialRecords = [];

    for (const [itemId, quantity] of totals.entries()) {
      const material = this.materials.get(
        `${order.tenantId}:${itemId}`
      );

      if (!material) {
        throw new WorkflowError(
          "MATERIAL_NOT_FOUND",
          `Material ${itemId} was not found.`,
          404
        );
      }

      const available = material.availableQuantity - material.reservedQuantity;

      if (available < quantity) {
        throw new WorkflowError(
          "INSUFFICIENT_MATERIAL",
          `Insufficient available quantity for material ${itemId}.`,
          409
        );
      }

      materialRecords.push({
        material,
        itemId,
        quantity
      });
    }

    for (const entry of materialRecords) {
      entry.material.reservedQuantity += entry.quantity;
      entry.material.version += 1;

      order.reservations.push({
        itemId: entry.itemId,
        quantity: entry.quantity,
        consumedQuantity: 0,
        releasedQuantity: 0
      });
    }
  }

  releaseUnusedReservations(order) {
    for (const reservation of order.reservations) {
      const remaining =
        reservation.quantity -
        reservation.consumedQuantity -
        reservation.releasedQuantity;

      if (remaining <= 0) {
        continue;
      }

      const material = this.materials.get(
        `${order.tenantId}:${reservation.itemId}`
      );

      if (material) {
        material.reservedQuantity -= remaining;
        material.version += 1;
      }

      reservation.releasedQuantity += remaining;
    }
  }

  appendEvent(input) {
    const event = {
      eventId: crypto.randomUUID(),
      tenantId: input.tenantId,
      orderId: input.orderId,
      eventType: input.eventType,
      fromState: input.fromState,
      toState: input.toState,
      actorId: input.actorId,
      role: input.role,
      version: input.version,
      metadata: clone(input.metadata || {}),
      occurredAt: this.clock()
    };

    this.events.push(event);
    return event;
  }
}

module.exports = {
  ProductionWorkflowEngine,
  WorkflowError,
  STATES,
  TRANSITIONS,
  ROLE_TRANSITIONS
};