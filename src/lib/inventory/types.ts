export type MaterialCategory =
  | "cement"
  | "steel"
  | "aggregate"
  | "brick"
  | "timber"
  | "waterproofing"
  | "other";

export type Unit = "bag" | "kg" | "ton" | "piece" | "m3" | "bundle" | (string & {});

export type ProjectZone =
  | "foundation"
  | "columns-beams"
  | "walls"
  | "slabs"
  | "roof"
  | "site-store";

export type LedgerType =
  | "receipt"
  | "issue"
  | "consumption"
  | "return"
  | "adjustment-plus"
  | "adjustment-minus";

export type UserRole = "admin" | "storekeeper" | "site-engineer" | "viewer";

export interface Material {
  id: string;
  name: string;
  category: MaterialCategory;
  unit: Unit;
  minimumStock: number;
  preferredSupplier: string;
}

export interface LedgerEntry {
  id: string;
  materialId: string;
  materialName?: string;
  type: LedgerType;
  quantity: number;
  unit: Unit;
  itemSpec?: string;
  zone: ProjectZone;
  note?: string;
  billImageUrl?: string;
  createdAt: string;
  createdBy: UserRole;
  idempotencyKey: string;
}

export interface StockBalance {
  materialId: string;
  onHand: number;
  reserved: number;
  available: number;
  lastUpdatedAt: string;
}

export interface InventoryDashboard {
  lowStockCount: number;
  pendingSyncCount: number;
  materialsTracked: number;
  todayMovementCount: number;
  balances: Array<StockBalance & { materialName: string; unit: Unit; minimumStock: number }>;
  recentEntries: LedgerEntry[];
}

export interface CreateLedgerInput {
  materialId: string;
  customMaterialName?: string;
  type: LedgerType;
  quantity: number;
  unit: Unit;
  itemSpec?: string;
  zone: ProjectZone;
  note?: string;
  billImageUrl?: string;
  createdBy: UserRole;
  idempotencyKey: string;
}
