export type ModuleKey =
  | "overview"
  | "procurement"
  | "suppliers"
  | "warehouse"
  | "inventory"
  | "planning"
  | "work-orders"
  | "quality"
  | "dispatch";

export type Status =
  | "Approved"
  | "Pending"
  | "In Progress"
  | "Completed"
  | "Delayed"
  | "On Hold"
  | "Critical"
  | "Received"
  | "Released";

export interface PurchaseOrder {
  id: string;
  supplier: string;
  date: string;
  expected: string;
  amount: number;
  status: Status;
}

export interface Supplier {
  id: string;
  name: string;
  category: string;
  rating: number;
  onTime: number;
  status: Status;
}

export interface InventoryItem {
  sku: string;
  name: string;
  category: string;
  warehouse: string;
  quantity: number;
  reorderLevel: number;
  unit: string;
}

export interface WorkOrder {
  id: string;
  product: string;
  line: string;
  planned: number;
  completed: number;
  due: string;
  status: Status;
}

export interface QualityInspection {
  id: string;
  batch: string;
  product: string;
  inspector: string;
  date: string;
  status: Status;
}

export interface Dispatch {
  id: string;
  customer: string;
  destination: string;
  items: number;
  date: string;
  status: Status;
}
