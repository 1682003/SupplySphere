"use strict";

const crypto = require("node:crypto");

class WarehouseDataError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.statusCode = 400;
  }
}

function required(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new WarehouseDataError("INVALID_FIELD", `${field} is required.`);
  }
  return value.trim();
}

function parseCsv(source) {
  if (typeof source !== "string" || !source.trim()) {
    throw new WarehouseDataError("EMPTY_CSV", "CSV content is empty.");
  }

  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];

    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      field = "";
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      if (ch === "\r" && source[i + 1] === "\n") i++;
    } else {
      field += ch;
    }
  }

  if (quoted) throw new WarehouseDataError("MALFORMED_CSV", "CSV contains an unclosed quoted field.");

  row.push(field);
  if (row.some((v) => v.length > 0)) rows.push(row);

  if (rows.length < 2) {
    throw new WarehouseDataError("MISSING_ROWS", "CSV must contain headers and at least one data row.");
  }

  const headers = rows.shift().map((h) => h.trim());
  if (new Set(headers).size !== headers.length) {
    throw new WarehouseDataError("DUPLICATE_HEADERS", "CSV contains duplicate headers.");
  }

  return rows.map((values, index) => {
    if (values.length !== headers.length) {
      throw new WarehouseDataError("COLUMN_COUNT", `CSV row ${index + 2} has an incorrect column count.`);
    }
    return Object.fromEntries(headers.map((header, i) => [header, values[i]]));
  });
}

function escapeCsv(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function barcodeFor(tenantId, itemId, lotId) {
  const tenant = required(tenantId, "tenantId");
  const item = required(itemId, "itemId");
  const lot = required(lotId, "lotId");

  const digest = crypto.createHash("sha256")
    .update(`${tenant}:${item}:${lot}`)
    .digest("hex")
    .slice(0, 20)
    .toUpperCase();

  return `SS-${digest}`;
}

class WarehouseDataService {
  constructor(options = {}) {
    this.engine = options.engine || null;
    this.imports = new Map();
  }

  previewInventoryCsv(input) {
    const tenantId = required(input.tenantId, "tenantId");
    const rows = parseCsv(input.csv);

    const requiredHeaders = ["itemId", "warehouseId", "lotId", "quantity"];
    const headers = Object.keys(rows[0]);

    for (const header of requiredHeaders) {
      if (!headers.includes(header)) {
        throw new WarehouseDataError("MISSING_HEADER", `Missing required column: ${header}`);
      }
    }

    const seen = new Set();

    const records = rows.map((row, index) => {
      const itemId = required(row.itemId, `row ${index + 2} itemId`);
      const warehouseId = required(row.warehouseId, `row ${index + 2} warehouseId`);
      const lotId = required(row.lotId, `row ${index + 2} lotId`);
      const amount = Number(row.quantity);

      if (!Number.isFinite(amount) || amount <= 0) {
        throw new WarehouseDataError("INVALID_QUANTITY", `Invalid quantity at row ${index + 2}.`);
      }

      const identity = `${itemId}:${warehouseId}:${lotId}`;
      if (seen.has(identity)) {
        throw new WarehouseDataError("DUPLICATE_ROW", `Duplicate stock lot at row ${index + 2}.`);
      }
      seen.add(identity);

      return {
        tenantId, itemId, warehouseId, lotId,
        quantity: amount,
        barcode: barcodeFor(tenantId, itemId, lotId)
      };
    });

    return {
      tenantId,
      rowCount: records.length,
      records
    };
  }

  importInventoryCsv(input) {
    if (!this.engine) {
      throw new WarehouseDataError("ENGINE_REQUIRED", "Inventory engine is required for import.");
    }

    const preview = this.previewInventoryCsv(input);
    const importId = required(input.importId, "importId");
    const identity = `${preview.tenantId}:${importId}`;
    const fingerprint = crypto.createHash("sha256")
      .update(JSON.stringify(preview.records)).digest("hex");

    const previous = this.imports.get(identity);
    if (previous) {
      if (previous.fingerprint !== fingerprint) {
        throw new WarehouseDataError("IMPORT_CONFLICT", "Import ID was reused with different content.");
      }
      return { ...previous.result, duplicate: true };
    }

    for (const record of preview.records) {
      this.engine.registerStock({
        tenantId: record.tenantId,
        itemId: record.itemId,
        warehouseId: record.warehouseId,
        lotId: record.lotId,
        quantity: record.quantity
      });
    }

    const result = {
      importId,
      imported: preview.records.length,
      duplicate: false
    };

    this.imports.set(identity, { fingerprint, result });
    return result;
  }

  exportLedgerCsv(tenantId) {
    tenantId = required(tenantId, "tenantId");

    if (!this.engine || typeof this.engine.listLedger !== "function") {
      throw new WarehouseDataError("ENGINE_REQUIRED", "Ledger engine is required for export.");
    }

    const columns = [
      "id", "createdAt", "tenantId", "itemId",
      "warehouseId", "lotId", "type", "quantity",
      "orderId", "batchId"
    ];

    const rows = this.engine.listLedger(tenantId);
    return [
      columns.join(","),
      ...rows.map((row) => columns.map((key) => escapeCsv(row[key])).join(","))
    ].join("\r\n");
  }
}

module.exports = {
  WarehouseDataService,
  WarehouseDataError,
  parseCsv,
  barcodeFor
};