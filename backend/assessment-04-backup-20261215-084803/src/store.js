const store = {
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

module.exports = store;