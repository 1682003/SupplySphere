"use strict";

const express = require("express");
const {
  requireAuth,
  requirePermission
} = require("../middleware/authorization");

const execution = require("../manufacturing/postgres-execution.cjs");

const router = express.Router();

router.use(requireAuth);

function sendError(res, error) {
  const message = error.message || "Manufacturing operation failed.";
  const status = /not found/i.test(message) ? 404 :
    /invalid|must be|positive|duplicate/i.test(message) ? 400 :
    /insufficient|cannot|exceeds|only|different work orders|already used|changed/i.test(message) ? 409 :
    500;

  return res.status(status).json({
    success: false,
    error: {
      code: status === 500 ? "MANUFACTURING_OPERATION_FAILED" : "MANUFACTURING_VALIDATION_ERROR",
      message: status === 500 ? "Manufacturing operation failed." : message
    }
  });
}

function tenant(req) {
  if (!req.user || !req.user.tenantId) {
    throw new Error("Authenticated tenant context is required.");
  }
  return req.user.tenantId;
}

function idempotency(req) {
  return req.get("Idempotency-Key") || req.body.idempotencyKey;
}

router.post(
  "/reservations",
  requirePermission("reservations:write"),
  async (req, res) => {
    try {
      const result = await execution.reserveMaterials({
        tenantId: tenant(req),
        workOrderId: req.body.workOrderId,
        warehouseId: req.body.warehouseId,
        items: req.body.items,
        idempotencyKey: idempotency(req)
      });
      return res.status(201).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }
);

router.post(
  "/reservations/:reservationId/consume",
  requirePermission("reservations:write"),
  async (req, res) => {
    try {
      const result = await execution.consumeReservation({
        tenantId: tenant(req),
        reservationId: req.params.reservationId,
        idempotencyKey: idempotency(req)
      });
      return res.json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }
);

router.post(
  "/batches",
  requirePermission("work_orders:write"),
  async (req, res) => {
    try {
      const result = await execution.createProductionBatch({
        tenantId: tenant(req),
        workOrderId: req.body.workOrderId,
        batchNumber: req.body.batchNumber,
        quantity: req.body.quantity,
        idempotencyKey: idempotency(req)
      });
      return res.status(201).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }
);

router.post(
  "/batches/:batchId/materials",
  requirePermission("work_orders:write"),
  async (req, res) => {
    try {
      const result = await execution.linkConsumedMaterialToBatch({
        tenantId: tenant(req),
        batchId: req.params.batchId,
        reservationId: req.body.reservationId,
        idempotencyKey: idempotency(req)
      });
      return res.status(201).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }
);


router.get(
  "/quality-inspections",
  requirePermission("quality_inspections:read"),
  async (req, res) => {
    try {
      const result = await execution.listQualityInspections({
        tenantId: tenant(req),
        batchId: req.query.batchId,
        limit: req.query.limit
      });

      return res.json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }
);

router.post(
  "/batches/:batchId/inspect",
  requirePermission("quality_inspections:write"),
  async (req, res) => {
    try {
      const result = await execution.inspectAndReleaseBatch({
        tenantId: tenant(req),
        batchId: req.params.batchId,
        inspectionNumber: req.body.inspectionNumber,
        decision: req.body.decision,
        notes: req.body.notes,
        warehouseId: req.body.warehouseId,
        idempotencyKey: idempotency(req)
      });

      return res.status(201).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }
);
module.exports = router;