import type {
  PurchaseOrder,
  Supplier,
  InventoryItem,
  WorkOrder,
  QualityInspection,
  Dispatch,
} from "@/types";

export const purchaseOrders: PurchaseOrder[] = [
  { id: "PO-2026-1042", supplier: "Apex Steel Industries", date: "15 Dec 2026", expected: "18 Dec 2026", amount: 485000, status: "Approved" },
  { id: "PO-2026-1041", supplier: "Prime Polymer Co.", date: "14 Dec 2026", expected: "19 Dec 2026", amount: 216500, status: "Pending" },
  { id: "PO-2026-1040", supplier: "Global Components Ltd.", date: "13 Dec 2026", expected: "16 Dec 2026", amount: 738000, status: "Delayed" },
  { id: "PO-2026-1039", supplier: "Metro Packaging", date: "12 Dec 2026", expected: "17 Dec 2026", amount: 92500, status: "Received" },
  { id: "PO-2026-1038", supplier: "Apex Steel Industries", date: "11 Dec 2026", expected: "15 Dec 2026", amount: 352000, status: "Approved" },
];

export const suppliers: Supplier[] = [
  { id: "SUP-001", name: "Apex Steel Industries", category: "Raw materials", rating: 4.8, onTime: 98, status: "Approved" },
  { id: "SUP-002", name: "Prime Polymer Co.", category: "Components", rating: 4.5, onTime: 94, status: "Approved" },
  { id: "SUP-003", name: "Global Components Ltd.", category: "Electronics", rating: 3.7, onTime: 76, status: "Delayed" },
  { id: "SUP-004", name: "Metro Packaging", category: "Packaging", rating: 4.6, onTime: 96, status: "Approved" },
  { id: "SUP-005", name: "Northern Industrial Supply", category: "Consumables", rating: 4.1, onTime: 88, status: "Pending" },
];

export const inventory: InventoryItem[] = [
  { sku: "RM-1001", name: "Cold Rolled Steel Sheet", category: "Raw material", warehouse: "WH-A · Raw Materials", quantity: 820, reorderLevel: 300, unit: "kg" },
  { sku: "RM-1002", name: "Industrial Polymer Resin", category: "Raw material", warehouse: "WH-A · Raw Materials", quantity: 145, reorderLevel: 200, unit: "kg" },
  { sku: "CP-2001", name: "Precision Bearing 6204", category: "Component", warehouse: "WH-B · Components", quantity: 1250, reorderLevel: 400, unit: "pcs" },
  { sku: "CP-2002", name: "Control Circuit Board", category: "Component", warehouse: "WH-B · Components", quantity: 86, reorderLevel: 100, unit: "pcs" },
  { sku: "PK-3001", name: "Corrugated Carton", category: "Packaging", warehouse: "WH-C · Packaging", quantity: 2400, reorderLevel: 500, unit: "pcs" },
];

export const workOrders: WorkOrder[] = [
  { id: "WO-2026-0218", product: "Industrial Pump Assembly", line: "Production Line A", planned: 500, completed: 325, due: "17 Dec 2026", status: "In Progress" },
  { id: "WO-2026-0217", product: "Hydraulic Valve Unit", line: "Production Line B", planned: 300, completed: 300, due: "15 Dec 2026", status: "Completed" },
  { id: "WO-2026-0216", product: "Motor Housing Assembly", line: "Production Line A", planned: 250, completed: 90, due: "16 Dec 2026", status: "Delayed" },
  { id: "WO-2026-0215", product: "Precision Gear Module", line: "Production Line C", planned: 400, completed: 0, due: "19 Dec 2026", status: "Pending" },
];

export const inspections: QualityInspection[] = [
  { id: "QC-0081", batch: "BATCH-2026-441", product: "Industrial Pump Assembly", inspector: "R. Sharma", date: "15 Dec 2026", status: "Pending" },
  { id: "QC-0080", batch: "BATCH-2026-440", product: "Hydraulic Valve Unit", inspector: "A. Patel", date: "15 Dec 2026", status: "Released" },
  { id: "QC-0079", batch: "BATCH-2026-439", product: "Motor Housing Assembly", inspector: "S. Verma", date: "14 Dec 2026", status: "On Hold" },
];

export const dispatches: Dispatch[] = [
  { id: "DSP-00621", customer: "Meridian Engineering", destination: "Pune, Maharashtra", items: 120, date: "15 Dec 2026", status: "Approved" },
  { id: "DSP-00620", customer: "Vertex Industrial", destination: "Indore, Madhya Pradesh", items: 80, date: "15 Dec 2026", status: "In Progress" },
  { id: "DSP-00619", customer: "National Equipment Co.", destination: "Ahmedabad, Gujarat", items: 65, date: "14 Dec 2026", status: "Completed" },
];
