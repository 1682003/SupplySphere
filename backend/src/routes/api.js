const express = require("express");
const { z } = require("zod");
const { randomUUID } = require("node:crypto");
const getTenantStore = require("../store");
const { success, failure, paginate } = require("../services/http");
const { requireAuth, requirePermission } = require("../middleware/authorization");

const router = express.Router();

router.use(requireAuth);

router.use((req, res, next) => {
  const path = req.path;
  const method = req.method;

  let permission = null;

  if (path.startsWith("/suppliers")) {
    permission = method === "GET" ? "suppliers:read" : "suppliers:write";
  } else if (path.startsWith("/purchase-orders")) {
    permission = method === "GET" ? "purchase_orders:read" : "purchase_orders:write";
  } else if (path.startsWith("/goods-receipts")) {
    permission = method === "GET" ? "goods_receipts:read" : "goods_receipts:write";
  } else if (path.startsWith("/warehouses")) {
    permission = method === "GET" ? "warehouses:read" : "warehouses:write";
  } else if (path.startsWith("/bills-of-materials")) {
    permission = method === "GET" ? "bom:read" : "bom:write";
  } else if (path.startsWith("/inventory")) {
    permission = method === "GET" ? "inventory:read" : "inventory:write";
  } else if (path.startsWith("/work-orders")) {
    permission = method === "GET" ? "work_orders:read" : "work_orders:write";
  } else if (path.startsWith("/quality-inspections")) {
    permission = method === "GET" ? "quality:read" : "quality:write";
  } else if (path.startsWith("/dispatches")) {
    permission = method === "GET" ? "dispatches:read" : "dispatches:write";
  }

  if (!permission) {
    return res.status(403).json({
      success: false,
      error: { code: "PERMISSION_NOT_CONFIGURED", message: "Permission is not configured for this endpoint." }
    });
  }

  return requirePermission(permission)(req, res, next);
});

const makeId = (prefix) =>
  `${prefix}-${randomUUID().slice(0, 8).toUpperCase()}`;

function parse(schema, body) {
  const result = schema.safeParse(body);

  if (!result.success) {
    throw failure(
      400,
      "VALIDATION_ERROR",
      "Request validation failed",
      result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message
      }))
    );
  }

  return result.data;
}

function find(collection, id, label) {
  const record = collection.find((item) => item.id === id);

  if (!record) {
    throw failure(404, "RESOURCE_NOT_FOUND", `${label} not found`);
  }

  return record;
}

function collectionRoutes(path, collectionName, prefix, schema) {
  router.get(`/${path}`, (req, res) => {
    const collection = getTenantStore(req.user.tenantId)[collectionName];
    const result = paginate(collection, req.query);
    return success(res, result.data, 200, result.meta);
  });

  router.get(`/${path}/:id`, (req, res) => {
    const collection = getTenantStore(req.user.tenantId)[collectionName];
    return success(res, find(collection, req.params.id, path));
  });

  router.post(`/${path}`, (req, res) => {
    const input = parse(schema, req.body);
    const record = {
      id: makeId(prefix),
      ...input,
      createdAt: new Date().toISOString()
    };

    const collection = getTenantStore(req.user.tenantId)[collectionName];
    collection.push(record);
    return success(res, record, 201);
  });
}

const supplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().email(),
  status: z.enum(["active", "inactive"]).default("active")
});

const warehouseSchema = z.object({
  name: z.string().trim().min(2).max(120),
  location: z.string().trim().min(2).max(120),
  status: z.enum(["active", "inactive"]).default("active")
});

const bomSchema = z.object({
  productSku: z.string().trim().min(1),
  productName: z.string().trim().min(2),
  materials: z.array(z.object({
    sku: z.string().trim().min(1),
    quantity: z.number().positive()
  })).min(1)
});

collectionRoutes("suppliers", "suppliers", "SUP", supplierSchema);
collectionRoutes("warehouses", "warehouses", "WH", warehouseSchema);
collectionRoutes("bills-of-materials", "billsOfMaterials", "BOM", bomSchema);

const purchaseOrderSchema = z.object({
  supplierId: z.string().min(1),
  items: z.array(z.object({
    sku: z.string().trim().min(1),
    quantity: z.number().positive(),
    unitPrice: z.number().nonnegative()
  })).min(1),
  notes: z.string().max(500).optional()
});

router.get("/purchase-orders", (req, res) => {
  const result = paginate(getTenantStore(req.user.tenantId).purchaseOrders, req.query);
  return success(res, result.data, 200, result.meta);
});

router.get("/purchase-orders/:id", (req, res) => {
  return success(res, find(getTenantStore(req.user.tenantId).purchaseOrders, req.params.id, "Purchase order"));
});

router.post("/purchase-orders", (req, res) => {
  const input = parse(purchaseOrderSchema, req.body);
  const supplier = find(getTenantStore(req.user.tenantId).suppliers, input.supplierId, "Supplier");

  if (supplier.status !== "active") {
    throw failure(409, "SUPPLIER_INACTIVE", "Supplier is inactive");
  }

  const totalAmount = input.items.reduce(
    (total, item) => total + item.quantity * item.unitPrice,
    0
  );

  const record = {
    id: makeId("PO"),
    ...input,
    totalAmount,
    currency: "INR",
    status: "draft",
    createdAt: new Date().toISOString()
  };

  getTenantStore(req.user.tenantId).purchaseOrders.push(record);
  return success(res, record, 201);
});

router.post("/purchase-orders/:id/submit", (req, res) => {
  const order = find(getTenantStore(req.user.tenantId).purchaseOrders, req.params.id, "Purchase order");

  if (order.status !== "draft") {
    throw failure(409, "INVALID_STATE_TRANSITION", "Only draft orders can be submitted");
  }

  order.status = "submitted";
  order.submittedAt = new Date().toISOString();

  return success(res, order);
});

router.get("/goods-receipts", (req, res) => {
  const result = paginate(getTenantStore(req.user.tenantId).goodsReceipts, req.query);
  return success(res, result.data, 200, result.meta);
});

router.post("/goods-receipts", (req, res) => {
  const schema = z.object({
    purchaseOrderId: z.string().min(1),
    warehouseId: z.string().min(1),
    items: z.array(z.object({
      sku: z.string().min(1),
      quantity: z.number().positive()
    })).min(1)
  });

  const input = parse(schema, req.body);
  const order = find(getTenantStore(req.user.tenantId).purchaseOrders, input.purchaseOrderId, "Purchase order");
  find(getTenantStore(req.user.tenantId).warehouses, input.warehouseId, "Warehouse");

  if (!["submitted", "partially_received"].includes(order.status)) {
    throw failure(409, "INVALID_RECEIPT_STATE", "Purchase order is not open for receiving");
  }

  for (const received of input.items) {
    const ordered = order.items.find((item) => item.sku === received.sku);

    if (!ordered) {
      throw failure(400, "UNORDERED_ITEM", `SKU ${received.sku} is not in this order`);
    }

    const alreadyReceived = getTenantStore(req.user.tenantId).goodsReceipts
      .filter((receipt) => receipt.purchaseOrderId === order.id)
      .flatMap((receipt) => receipt.items)
      .filter((item) => item.sku === received.sku)
      .reduce((sum, item) => sum + item.quantity, 0);

    if (alreadyReceived + received.quantity > ordered.quantity) {
      throw failure(409, "RECEIPT_EXCEEDS_ORDER", "Received quantity exceeds ordered quantity");
    }
  }

  const receipt = {
    id: makeId("GR"),
    ...input,
    createdAt: new Date().toISOString()
  };

  getTenantStore(req.user.tenantId).goodsReceipts.push(receipt);

  for (const received of input.items) {
    let inventory = getTenantStore(req.user.tenantId).inventory.find(
      (item) => item.sku === received.sku && item.warehouseId === input.warehouseId
    );

    if (!inventory) {
      inventory = {
        id: makeId("INV"),
        warehouseId: input.warehouseId,
        sku: received.sku,
        itemName: received.sku,
        quantity: 0,
        reservedQuantity: 0,
        unit: "pcs"
      };
      getTenantStore(req.user.tenantId).inventory.push(inventory);
    }

    inventory.quantity += received.quantity;
    inventory.updatedAt = new Date().toISOString();
  }

  const totals = new Map();

  for (const existing of getTenantStore(req.user.tenantId).goodsReceipts.filter((item) => item.purchaseOrderId === order.id)) {
    for (const item of existing.items) {
      totals.set(item.sku, (totals.get(item.sku) || 0) + item.quantity);
    }
  }

  order.status = order.items.every(
    (item) => (totals.get(item.sku) || 0) >= item.quantity
  ) ? "received" : "partially_received";

  return success(res, receipt, 201);
});

router.get("/inventory", (req, res) => {
  let items = [...getTenantStore(req.user.tenantId).inventory];

  if (req.query.sku) {
    items = items.filter((item) => item.sku === req.query.sku);
  }

  if (req.query.warehouseId) {
    items = items.filter((item) => item.warehouseId === req.query.warehouseId);
  }

  const result = paginate(items, req.query);
  return success(res, result.data, 200, result.meta);
});

router.get("/inventory/:id", (req, res) => {
  return success(res, find(getTenantStore(req.user.tenantId).inventory, req.params.id, "Inventory item"));
});

router.post("/inventory/:id/adjust", (req, res) => {
  const input = parse(z.object({
    quantityChange: z.number().int().refine((value) => value !== 0),
    reason: z.string().trim().min(3).max(250)
  }), req.body);

  const item = find(getTenantStore(req.user.tenantId).inventory, req.params.id, "Inventory item");
  const newQuantity = item.quantity + input.quantityChange;

  if (newQuantity < item.reservedQuantity || newQuantity < 0) {
    throw failure(409, "INSUFFICIENT_AVAILABLE_STOCK", "Adjustment would violate reserved stock");
  }

  item.quantity = newQuantity;
  item.updatedAt = new Date().toISOString();

  return success(res, {
    ...item,
    adjustmentReason: input.reason
  });
});

const workOrderSchema = z.object({
  productSku: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  priority: z.enum(["low", "normal", "high"]).default("normal"),
  bomId: z.string().optional()
});

router.get("/work-orders", (req, res) => {
  const result = paginate(getTenantStore(req.user.tenantId).workOrders, req.query);
  return success(res, result.data, 200, result.meta);
});

router.post("/work-orders", (req, res) => {
  const input = parse(workOrderSchema, req.body);

  if (input.bomId) {
    find(getTenantStore(req.user.tenantId).billsOfMaterials, input.bomId, "Bill of materials");
  }

  const record = {
    id: makeId("WO"),
    ...input,
    status: "planned",
    createdAt: new Date().toISOString()
  };

  getTenantStore(req.user.tenantId).workOrders.push(record);
  return success(res, record, 201);
});

router.post("/work-orders/:id/status", (req, res) => {
  const input = parse(z.object({
    status: z.enum(["planned", "released", "in_progress", "completed", "cancelled"])
  }), req.body);

  const order = find(getTenantStore(req.user.tenantId).workOrders, req.params.id, "Work order");

  const transitions = {
    planned: ["released", "cancelled"],
    released: ["in_progress", "cancelled"],
    in_progress: ["completed", "cancelled"],
    completed: [],
    cancelled: []
  };

  if (!transitions[order.status].includes(input.status)) {
    throw failure(409, "INVALID_STATE_TRANSITION", "Invalid work order status transition");
  }

  order.status = input.status;
  order.updatedAt = new Date().toISOString();

  return success(res, order);
});

router.get("/quality-inspections", (req, res) => {
  const result = paginate(getTenantStore(req.user.tenantId).qualityInspections, req.query);
  return success(res, result.data, 200, result.meta);
});

router.post("/quality-inspections", (req, res) => {
  const input = parse(z.object({
    workOrderId: z.string().min(1),
    result: z.enum(["passed", "failed", "pending"]),
    notes: z.string().max(1000).optional()
  }), req.body);

  find(getTenantStore(req.user.tenantId).workOrders, input.workOrderId, "Work order");

  const record = {
    id: makeId("QI"),
    ...input,
    createdAt: new Date().toISOString()
  };

  getTenantStore(req.user.tenantId).qualityInspections.push(record);
  return success(res, record, 201);
});

router.get("/dispatches", (req, res) => {
  const result = paginate(getTenantStore(req.user.tenantId).dispatches, req.query);
  return success(res, result.data, 200, result.meta);
});

router.post("/dispatches", (req, res) => {
  const input = parse(z.object({
    workOrderId: z.string().min(1),
    destination: z.string().trim().min(2),
    quantity: z.number().int().positive()
  }), req.body);

  const order = find(getTenantStore(req.user.tenantId).workOrders, input.workOrderId, "Work order");

  if (order.status !== "completed") {
    throw failure(409, "WORK_ORDER_NOT_COMPLETED", "Work order must be completed before dispatch");
  }

  if (input.quantity > order.quantity) {
    throw failure(400, "DISPATCH_EXCEEDS_ORDER", "Dispatch quantity exceeds work order quantity");
  }

  const record = {
    id: makeId("DSP"),
    ...input,
    status: "prepared",
    createdAt: new Date().toISOString()
  };

  getTenantStore(req.user.tenantId).dispatches.push(record);
  return success(res, record, 201);
});

module.exports = router;