const initialTemplate = {
  suppliers: [
    {
      id: "SUP-001",
      name: "Central Industrial Components",
      email: "orders@example.test",
      status: "active"
    }
  ],
  purchaseOrders: [],
  goodsReceipts: [],
  warehouses: [
    {
      id: "WH-001",
      name: "Main Warehouse",
      location: "Plant A",
      status: "active"
    }
  ],
  inventory: [
    {
      id: "INV-001",
      warehouseId: "WH-001",
      sku: "STEEL-001",
      itemName: "Industrial Steel Sheet",
      quantity: 120,
      reservedQuantity: 0,
      unit: "pcs"
    }
  ],
  billsOfMaterials: [],
  workOrders: [],
  qualityInspections: [],
  dispatches: []
};

const tenantStores = new Map();

function getTenantStore(tenantId) {
  if (!tenantId || typeof tenantId !== "string") {
    throw new Error("A valid authenticated tenant ID is required.");
  }

  if (!tenantStores.has(tenantId)) {
    const isolatedStore = JSON.parse(JSON.stringify(initialTemplate));
    tenantStores.set(tenantId, isolatedStore);
  }

  return tenantStores.get(tenantId);
}

function resetTenantStore(tenantId) {
  if (!tenantId || typeof tenantId !== "string") {
    throw new Error("A valid tenant ID is required.");
  }

  tenantStores.delete(tenantId);
}

module.exports = getTenantStore;
module.exports.resetTenantStore = resetTenantStore;