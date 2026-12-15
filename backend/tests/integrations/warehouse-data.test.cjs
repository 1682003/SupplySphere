"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  WarehouseDataService,
  WarehouseDataError,
  parseCsv,
  barcodeFor
} = require("../../src/integrations/warehouse-data.cjs");

const { ManufacturingExecutionEngine } =
  require("../../src/manufacturing/manufacturing-execution.cjs");

const csv = [
  "itemId,warehouseId,lotId,quantity",
  "steel,warehouse-1,lot-1,50",
  "copper,warehouse-1,lot-2,25"
].join("\n");

test("parses ordinary CSV rows", () => {
  assert.equal(parseCsv(csv).length, 2);
});

test("parses quoted commas and escaped quotes", () => {
  const rows = parseCsv('itemId,description\nsteel,"Steel, ""grade A"""');
  assert.equal(rows[0].description, 'Steel, "grade A"');
});

test("rejects unclosed quoted fields", () => {
  assert.throws(() => parseCsv('itemId,description\nsteel,"broken'), {
    code: "MALFORMED_CSV"
  });
});

test("rejects duplicate CSV headers", () => {
  assert.throws(() => parseCsv("itemId,itemId\nsteel,steel"), {
    code: "DUPLICATE_HEADERS"
  });
});

test("validates required inventory columns", () => {
  const service = new WarehouseDataService();
  assert.throws(() => service.previewInventoryCsv({
    tenantId: "tenant-a",
    csv: "itemId,quantity\nsteel,10"
  }), { code: "MISSING_HEADER" });
});

test("rejects duplicate lots and invalid quantities", () => {
  const service = new WarehouseDataService();
  assert.throws(() => service.previewInventoryCsv({
    tenantId: "tenant-a",
    csv: "itemId,warehouseId,lotId,quantity\nsteel,w1,l1,10\nsteel,w1,l1,20"
  }), { code: "DUPLICATE_ROW" });

  assert.throws(() => service.previewInventoryCsv({
    tenantId: "tenant-a",
    csv: "itemId,warehouseId,lotId,quantity\nsteel,w1,l1,-5"
  }), { code: "INVALID_QUANTITY" });
});

test("generates stable tenant-scoped barcode identifiers", () => {
  const first = barcodeFor("tenant-a", "steel", "lot-1");
  assert.equal(first, barcodeFor("tenant-a", "steel", "lot-1"));
  assert.notEqual(first, barcodeFor("tenant-b", "steel", "lot-1"));
  assert.match(first, /^SS-[A-F0-9]{20}$/);
});

test("imports stock and makes repeated identical import idempotent", () => {
  const engine = new ManufacturingExecutionEngine();
  const service = new WarehouseDataService({ engine });

  const input = { tenantId: "tenant-a", importId: "import-1", csv };
  assert.equal(service.importInventoryCsv(input).imported, 2);
  assert.equal(service.importInventoryCsv(input).duplicate, true);

  assert.equal(engine.getStock("tenant-a", "steel", "warehouse-1", "lot-1").available, 50);
});

test("rejects conflicting reuse of import ID", () => {
  const service = new WarehouseDataService({
    engine: new ManufacturingExecutionEngine()
  });

  service.importInventoryCsv({
    tenantId: "tenant-a", importId: "import-1", csv
  });

  assert.throws(() => service.importInventoryCsv({
    tenantId: "tenant-a",
    importId: "import-1",
    csv: "itemId,warehouseId,lotId,quantity\nsteel,w1,l1,99"
  }), { code: "IMPORT_CONFLICT" });
});

test("exports tenant inventory ledger as CSV", () => {
  const engine = new ManufacturingExecutionEngine();
  engine.registerStock({
    tenantId: "tenant-a", itemId: "steel",
    warehouseId: "w1", lotId: "l1", quantity: 10
  });

  const service = new WarehouseDataService({ engine });
  const result = service.exportLedgerCsv("tenant-a");

  assert.match(result, /createdAt/);
  assert.match(result, /opening_stock/);
  assert.match(result, /steel/);
});

test("does not export another tenant ledger", () => {
  const engine = new ManufacturingExecutionEngine();
  engine.registerStock({
    tenantId: "tenant-b", itemId: "secret-item",
    warehouseId: "w1", lotId: "l1", quantity: 10
  });

  const service = new WarehouseDataService({ engine });
  assert.doesNotMatch(service.exportLedgerCsv("tenant-a"), /secret-item/);
});