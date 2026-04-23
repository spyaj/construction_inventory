import {
  CreateLedgerInput,
  InventoryDashboard,
  LedgerEntry,
  LedgerType,
  Material,
  ProjectZone,
  StockBalance,
  Unit,
  UserRole,
} from "@/lib/inventory/types";

const materials: Material[] = [
  {
    id: "MAT-001",
    name: "OPC Cement 50kg",
    category: "cement",
    unit: "bag",
    minimumStock: 250,
    preferredSupplier: "Hetauda Cement Supply",
  },
  {
    id: "MAT-002",
    name: "TMT Rebar 16mm",
    category: "steel",
    unit: "ton",
    minimumStock: 12,
    preferredSupplier: "Kathmandu Steel Traders",
  },
  {
    id: "MAT-003",
    name: "Red Brick",
    category: "brick",
    unit: "piece",
    minimumStock: 20000,
    preferredSupplier: "Bhaktapur Brick Works",
  },
  {
    id: "MAT-004",
    name: "River Sand",
    category: "aggregate",
    unit: "m3",
    minimumStock: 90,
    preferredSupplier: "Trishuli Aggregate Hub",
  },
];

const ledger: LedgerEntry[] = [
  {
    id: "LED-001",
    materialId: "MAT-001",
    type: "receipt",
    quantity: 700,
    unit: "bag",
    zone: "site-store",
    note: "Initial receipt batch A01",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 36).toISOString(),
    createdBy: "storekeeper",
    idempotencyKey: "seed-1",
  },
  {
    id: "LED-002",
    materialId: "MAT-002",
    type: "receipt",
    quantity: 20,
    unit: "ton",
    zone: "site-store",
    note: "Foundation steel",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 32).toISOString(),
    createdBy: "storekeeper",
    idempotencyKey: "seed-2",
  },
  {
    id: "LED-003",
    materialId: "MAT-001",
    type: "issue",
    quantity: 220,
    unit: "bag",
    zone: "foundation",
    note: "Footing concrete mix",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 8).toISOString(),
    createdBy: "site-engineer",
    idempotencyKey: "seed-3",
  },
  {
    id: "LED-004",
    materialId: "MAT-002",
    type: "consumption",
    quantity: 7,
    unit: "ton",
    zone: "columns-beams",
    note: "Column cage work",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 4).toISOString(),
    createdBy: "site-engineer",
    idempotencyKey: "seed-4",
  },
  {
    id: "LED-005",
    materialId: "MAT-003",
    type: "receipt",
    quantity: 60000,
    unit: "piece",
    zone: "site-store",
    note: "Lot B",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
    createdBy: "storekeeper",
    idempotencyKey: "seed-5",
  },
];

const appliedIdempotency = new Set<string>(ledger.map((entry) => entry.idempotencyKey));

function stockDelta(type: LedgerType, quantity: number): number {
  if (type === "receipt" || type === "return" || type === "adjustment-plus") {
    return quantity;
  }

  return -quantity;
}

type EntryPatch = {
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
};

function validateMaterialTimeline(entriesForMaterial: LedgerEntry[]): boolean {
  const ordered = [...entriesForMaterial].sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
  let running = 0;

  for (const item of ordered) {
    running += stockDelta(item.type, item.quantity);
    if (running < 0) return false;
  }

  return true;
}

function canApplyEntryMutation(originalEntry: LedgerEntry, replacementEntry: LedgerEntry): boolean {
  const materialIds = new Set([originalEntry.materialId, replacementEntry.materialId]);

  for (const materialId of materialIds) {
    const entriesForMaterial = ledger.filter((entry) => {
      if (entry.id === originalEntry.id) {
        return replacementEntry.materialId === materialId;
      }

      return entry.materialId === materialId;
    }).map((entry) => (entry.id === originalEntry.id ? replacementEntry : entry));

    if (!validateMaterialTimeline(entriesForMaterial)) {
      return false;
    }
  }

  return true;
}

function canDeleteEntry(target: LedgerEntry): boolean {
  const remaining = ledger.filter((entry) => entry.id !== target.id && entry.materialId === target.materialId);
  return validateMaterialTimeline(remaining);
}

function makeCustomMaterialId(name: string) {
  const compact = name.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const seed = compact || "CUSTOM";
  return `MAT-${seed}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

function ensureMaterial(materialId: string, customMaterialName?: string): string | null {
  if (materials.find((item) => item.id === materialId)) {
    return materialId;
  }

  const name = customMaterialName?.trim();
  if (!name) return null;

  const existingByName = materials.find((item) => item.name.toLowerCase() === name.toLowerCase());
  if (existingByName) return existingByName.id;

  const nextId = makeCustomMaterialId(name);
  materials.push({
    id: nextId,
    name,
    category: "other",
    unit: "bag",
    minimumStock: 0,
    preferredSupplier: "Custom Entry",
  });

  return nextId;
}

function computeBalances(): StockBalance[] {
  const map = new Map<string, StockBalance>();

  materials.forEach((material) => {
    map.set(material.id, {
      materialId: material.id,
      onHand: 0,
      reserved: 0,
      available: 0,
      lastUpdatedAt: new Date(0).toISOString(),
    });
  });

  for (const entry of ledger) {
    const found = map.get(entry.materialId);
    if (!found) continue;

    found.onHand += stockDelta(entry.type, entry.quantity);
    found.available = found.onHand - found.reserved;
    found.lastUpdatedAt = entry.createdAt;
  }

  return Array.from(map.values());
}

export function listMaterials(): Material[] {
  return materials;
}

export function listLedger(limit = 20): LedgerEntry[] {
  return [...ledger].sort((a, b) => (a.createdAt > b.createdAt ? -1 : 1)).slice(0, limit);
}

export function getDashboard(): InventoryDashboard {
  const balances = computeBalances();
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const todayMovementCount = ledger.filter((entry) => {
    return new Date(entry.createdAt).getTime() >= today.getTime();
  }).length;

  const withMaterial = balances
    .map((balance) => {
      const material = materials.find((item) => item.id === balance.materialId);
      if (!material) return null;

      return {
        ...balance,
        materialName: material.name,
        unit: material.unit,
        minimumStock: material.minimumStock,
      };
    })
    .filter((value): value is NonNullable<typeof value> => value !== null)
    .sort((a, b) => a.available - b.available);

  const lowStockCount = withMaterial.filter(
    (item) => item.available <= item.minimumStock,
  ).length;

  return {
    lowStockCount,
    pendingSyncCount: 0,
    materialsTracked: materials.length,
    todayMovementCount,
    balances: withMaterial,
    recentEntries: listLedger(8),
  };
}

export function createLedgerEntry(input: CreateLedgerInput): {
  ok: true;
  entry: LedgerEntry;
  dashboard: InventoryDashboard;
} | {
  ok: false;
  reason: string;
} {
  if (appliedIdempotency.has(input.idempotencyKey)) {
    return { ok: false, reason: "duplicate-idempotency-key" };
  }

  const resolvedMaterialId = ensureMaterial(input.materialId, input.customMaterialName);
  if (!resolvedMaterialId) {
    return { ok: false, reason: "material-not-found" };
  }

  if (input.quantity <= 0) {
    return { ok: false, reason: "invalid-quantity" };
  }

  const balances = computeBalances();
  const current = balances.find((balance) => balance.materialId === resolvedMaterialId);
  if (!current) {
    return { ok: false, reason: "stock-balance-not-found" };
  }

  const projected = current.onHand + stockDelta(input.type, input.quantity);
  if (projected < 0) {
    return { ok: false, reason: "negative-stock-blocked" };
  }

  const entry: LedgerEntry = {
    id: `LED-${String(ledger.length + 1).padStart(3, "0")}`,
    materialId: resolvedMaterialId,
    type: input.type,
    quantity: input.quantity,
    unit: input.unit,
    itemSpec: input.itemSpec,
    zone: input.zone,
    note: input.note,
    billImageUrl: input.billImageUrl,
    createdAt: new Date().toISOString(),
    createdBy: input.createdBy,
    idempotencyKey: input.idempotencyKey,
  };

  ledger.push(entry);
  appliedIdempotency.add(entry.idempotencyKey);

  return {
    ok: true,
    entry,
    dashboard: getDashboard(),
  };
}

export function updateLedgerEntry(
  id: string,
  patch: EntryPatch,
):
  | { ok: true; entry: LedgerEntry; dashboard: InventoryDashboard }
  | { ok: false; reason: string } {
  const index = ledger.findIndex((item) => item.id === id);
  if (index < 0) return { ok: false, reason: "entry-not-found" };

  if (patch.quantity <= 0) return { ok: false, reason: "invalid-quantity" };

  const resolvedMaterialId = ensureMaterial(patch.materialId, patch.customMaterialName);
  if (!resolvedMaterialId) return { ok: false, reason: "material-not-found" };

  const existing = ledger[index];
  const updated: LedgerEntry = {
    ...existing,
    materialId: resolvedMaterialId,
    type: patch.type,
    quantity: patch.quantity,
    unit: patch.unit,
    itemSpec: patch.itemSpec,
    zone: patch.zone,
    note: patch.note,
    billImageUrl: patch.billImageUrl,
    createdBy: patch.createdBy,
  };

  if (!canApplyEntryMutation(existing, updated)) {
    return { ok: false, reason: "negative-stock-blocked" };
  }

  ledger[index] = updated;
  return { ok: true, entry: updated, dashboard: getDashboard() };
}

export function deleteLedgerEntry(
  id: string,
):
  | { ok: true; dashboard: InventoryDashboard }
  | { ok: false; reason: string } {
  const index = ledger.findIndex((item) => item.id === id);
  if (index < 0) return { ok: false, reason: "entry-not-found" };

  const existing = ledger[index];
  if (!canDeleteEntry(existing)) {
    return { ok: false, reason: "negative-stock-blocked" };
  }

  ledger.splice(index, 1);
  return { ok: true, dashboard: getDashboard() };
}
