import { getSupabaseServer } from "@/lib/supabase/server";
import { uploadToCloudinary } from "@/lib/cloudinary/upload";
import {
  createLedgerEntry as createLedgerEntryLocal,
  deleteLedgerEntry as deleteLedgerEntryLocal,
  getDashboard as getDashboardLocal,
  listLedger as listLedgerLocal,
  listMaterials as listMaterialsLocal,
  updateLedgerEntry as updateLedgerEntryLocal,
} from "@/lib/inventory/store";
import {
  CreateLedgerInput,
  InventoryDashboard,
  LedgerEntry,
  Material,
  ProjectZone,
  Unit,
  UserRole,
} from "@/lib/inventory/types";

type DbMaterial = {
  id: string;
  name: string;
  category: Material["category"];
  minimum_stock: number;
  preferred_supplier: string;
  created_at: string;
};

type DbLedger = {
  id: string;
  material_id: string;
  movement_type: LedgerEntry["type"];
  quantity: number;
  unit: Unit;
  item_spec: string | null;
  zone: LedgerEntry["zone"];
  note: string | null;
  bill_image_url: string | null;
  created_at: string;
  created_by: LedgerEntry["createdBy"];
  idempotency_key: string;
  materials?: { name: string } | Array<{ name: string }> | null;
};

const DEFAULT_UNIT: Unit = "bag";

type UpdateLedgerInput = {
  materialId: string;
  customMaterialName?: string;
  type: LedgerEntry["type"];
  quantity: number;
  unit: Unit;
  itemSpec?: string;
  zone: ProjectZone;
  note?: string;
  billImageUrl?: string;
  createdBy: UserRole;
};

function shouldUseLocalStore() {
  return !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY;
}

function applyLocalLedgerFilters(
  entries: LedgerEntry[],
  filters?: {
    materialId?: string;
    type?: LedgerEntry["type"];
    from?: string;
    to?: string;
    limit?: number;
  },
): LedgerEntry[] {
  let filtered = entries;

  if (filters?.materialId) {
    filtered = filtered.filter((entry) => entry.materialId === filters.materialId);
  }

  if (filters?.type) {
    filtered = filtered.filter((entry) => entry.type === filters.type);
  }

  if (filters?.from) {
    const fromTs = new Date(filters.from).getTime();
    filtered = filtered.filter((entry) => new Date(entry.createdAt).getTime() >= fromTs);
  }

  if (filters?.to) {
    const toTs = new Date(filters.to).getTime();
    filtered = filtered.filter((entry) => new Date(entry.createdAt).getTime() <= toTs);
  }

  return filtered.slice(0, filters?.limit ?? 100);
}

function toLedgerEntry(row: DbLedger): LedgerEntry {
  const materialName = Array.isArray(row.materials)
    ? row.materials[0]?.name
    : row.materials?.name;

  return {
    id: row.id,
    materialId: row.material_id,
    materialName,
    type: row.movement_type,
    quantity: row.quantity,
    unit: row.unit ?? DEFAULT_UNIT,
    itemSpec: row.item_spec ?? undefined,
    zone: row.zone,
    note: row.note ?? undefined,
    billImageUrl: row.bill_image_url ?? undefined,
    createdAt: row.created_at,
    createdBy: row.created_by,
    idempotencyKey: row.idempotency_key,
  };
}

function makeCustomMaterialId(name: string) {
  const compact = name.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const seed = compact || "CUSTOM";
  return `MAT-${seed}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

async function ensureMaterialForInput(
  materialId: string,
  customMaterialName: string | undefined,
): Promise<string | null> {
  const materialList = await listMaterials();
  if (materialList.find((item) => item.id === materialId)) {
    return materialId;
  }

  const name = customMaterialName?.trim();
  if (!name) return null;

  const existingByName = materialList.find((item) => item.name.toLowerCase() === name.toLowerCase());
  if (existingByName) return existingByName.id;

  if (shouldUseLocalStore()) {
    return makeCustomMaterialId(name);
  }

  const supabaseServer = getSupabaseServer();
  const customId = makeCustomMaterialId(name);
  const payload = {
    id: customId,
    name,
    category: "other" as Material["category"],
    minimum_stock: 0,
    preferred_supplier: "Custom Entry",
  };

  const { error } = await supabaseServer.from("materials").insert(payload as never);
  if (error) throw error;

  return customId;
}

async function ensureSeedMaterials() {
  const supabaseServer = getSupabaseServer();
  const { data: existing, error } = await supabaseServer.from("materials").select("id").limit(1);
  if (error) throw error;
  if (existing && existing.length > 0) return;

  const seed: Array<Omit<DbMaterial, "created_at">> = [
    {
      id: "MAT-001",
      name: "OPC Cement",
      category: "cement",
      minimum_stock: 250,
      preferred_supplier: "Hetauda Cement Supply",
    },
    {
      id: "MAT-002",
      name: "TMT Rebar",
      category: "steel",
      minimum_stock: 12,
      preferred_supplier: "Kathmandu Steel Traders",
    },
    {
      id: "MAT-003",
      name: "Red Brick",
      category: "brick",
      minimum_stock: 20000,
      preferred_supplier: "Bhaktapur Brick Works",
    },
    {
      id: "MAT-004",
      name: "River Sand",
      category: "aggregate",
      minimum_stock: 90,
      preferred_supplier: "Trishuli Aggregate Hub",
    },
  ];

  const { error: insertError } = await supabaseServer.from("materials").insert(seed as never);
  if (insertError) throw insertError;
}

export async function listMaterials(): Promise<Material[]> {
  if (shouldUseLocalStore()) {
    return listMaterialsLocal();
  }

  const supabaseServer = getSupabaseServer();
  await ensureSeedMaterials();

  const { data, error } = await supabaseServer
    .from("materials")
    .select("id,name,category,minimum_stock,preferred_supplier")
    .order("name", { ascending: true });

  if (error) throw error;

  return (data as DbMaterial[]).map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category,
    unit: DEFAULT_UNIT,
    minimumStock: row.minimum_stock,
    preferredSupplier: row.preferred_supplier,
  }));
}

export async function listLedger(filters?: {
  materialId?: string;
  type?: LedgerEntry["type"];
  from?: string;
  to?: string;
  limit?: number;
}): Promise<LedgerEntry[]> {
  if (shouldUseLocalStore()) {
    return applyLocalLedgerFilters(listLedgerLocal(5000), filters);
  }

  const supabaseServer = getSupabaseServer();
  let query = supabaseServer
    .from("ledger_entries")
    .select(
      "id,material_id,movement_type,quantity,unit,item_spec,zone,note,bill_image_url,created_at,created_by,idempotency_key,materials(name)",
    )
    .order("created_at", { ascending: false })
    .limit(filters?.limit ?? 100);

  if (filters?.materialId) query = query.eq("material_id", filters.materialId);
  if (filters?.type) query = query.eq("movement_type", filters.type);
  if (filters?.from) query = query.gte("created_at", filters.from);
  if (filters?.to) query = query.lte("created_at", filters.to);

  const { data, error } = await query;
  if (error) throw error;

  return ((data ?? []) as DbLedger[]).map(toLedgerEntry);
}

function stockDelta(type: LedgerEntry["type"], quantity: number): number {
  if (type === "receipt" || type === "return" || type === "adjustment-plus") return quantity;
  return -quantity;
}

function validateMaterialTimeline(entriesForMaterial: LedgerEntry[]): boolean {
  const ordered = [...entriesForMaterial].sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
  let running = 0;

  for (const item of ordered) {
    running += stockDelta(item.type, item.quantity);
    if (running < 0) return false;
  }

  return true;
}

function validateWithReplacement(
  allEntries: LedgerEntry[],
  originalEntry: LedgerEntry,
  replacementEntry: LedgerEntry,
): boolean {
  const materialIds = new Set([originalEntry.materialId, replacementEntry.materialId]);

  for (const materialId of materialIds) {
    const entriesForMaterial = allEntries
      .filter((entry) => {
        if (entry.id === originalEntry.id) {
          return replacementEntry.materialId === materialId;
        }

        return entry.materialId === materialId;
      })
      .map((entry) => (entry.id === originalEntry.id ? replacementEntry : entry));

    if (!validateMaterialTimeline(entriesForMaterial)) {
      return false;
    }
  }

  return true;
}

function validateAfterDelete(allEntries: LedgerEntry[], target: LedgerEntry): boolean {
  const remaining = allEntries.filter(
    (entry) => entry.id !== target.id && entry.materialId === target.materialId,
  );
  return validateMaterialTimeline(remaining);
}

export async function getDashboard(): Promise<InventoryDashboard> {
  if (shouldUseLocalStore()) {
    return getDashboardLocal();
  }

  const [materials, entries] = await Promise.all([listMaterials(), listLedger({ limit: 500 })]);

  const balanceMap = new Map<string, { onHand: number; lastUpdatedAt: string }>();
  materials.forEach((material) => {
    balanceMap.set(material.id, {
      onHand: 0,
      lastUpdatedAt: new Date(0).toISOString(),
    });
  });

  for (const entry of [...entries].reverse()) {
    const found = balanceMap.get(entry.materialId);
    if (!found) continue;
    found.onHand += stockDelta(entry.type, entry.quantity);
    found.lastUpdatedAt = entry.createdAt;
  }

  const balances = materials
    .map((material) => {
      const current = balanceMap.get(material.id);
      const onHand = current?.onHand ?? 0;
      return {
        materialId: material.id,
        materialName: material.name,
        unit: material.unit,
        minimumStock: material.minimumStock,
        onHand,
        reserved: 0,
        available: onHand,
        lastUpdatedAt: current?.lastUpdatedAt ?? new Date(0).toISOString(),
      };
    })
    .sort((a, b) => a.available - b.available);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayMovementCount = entries.filter(
    (entry) => new Date(entry.createdAt).getTime() >= today.getTime(),
  ).length;

  return {
    lowStockCount: balances.filter((row) => row.available <= row.minimumStock).length,
    pendingSyncCount: 0,
    materialsTracked: materials.length,
    todayMovementCount,
    balances,
    recentEntries: entries.slice(0, 8),
  };
}

export async function createLedgerEntry(input: CreateLedgerInput): Promise<
  | { ok: true; entry: LedgerEntry; dashboard: InventoryDashboard }
  | { ok: false; reason: string }
> {
  if (shouldUseLocalStore()) {
    return createLedgerEntryLocal(input);
  }

  const supabaseServer = getSupabaseServer();
  if (input.quantity <= 0) return { ok: false, reason: "invalid-quantity" };

  const { data: dupeRows, error: dupeError } = await supabaseServer
    .from("ledger_entries")
    .select("id")
    .eq("idempotency_key", input.idempotencyKey)
    .limit(1);

  if (dupeError) throw dupeError;
  if (dupeRows && dupeRows.length > 0) return { ok: false, reason: "duplicate-idempotency-key" };

  const resolvedMaterialId = await ensureMaterialForInput(input.materialId, input.customMaterialName);
  if (!resolvedMaterialId) return { ok: false, reason: "material-not-found" };

  const existingEntries = await listLedger({ materialId: resolvedMaterialId, limit: 5000 });
  const onHand = existingEntries.reduce((sum, entry) => sum + stockDelta(entry.type, entry.quantity), 0);
  const projected = onHand + stockDelta(input.type, input.quantity);
  if (projected < 0) return { ok: false, reason: "negative-stock-blocked" };

  const payload = {
    material_id: resolvedMaterialId,
    movement_type: input.type,
    quantity: input.quantity,
    unit: input.unit,
    item_spec: input.itemSpec ?? null,
    zone: input.zone,
    note: input.note ?? null,
    bill_image_url: input.billImageUrl ?? null,
    created_by: input.createdBy,
    idempotency_key: input.idempotencyKey,
  };

  const { data, error } = await supabaseServer
    .from("ledger_entries")
    .insert(payload as never)
    .select(
      "id,material_id,movement_type,quantity,unit,item_spec,zone,note,bill_image_url,created_at,created_by,idempotency_key,materials(name)",
    )
    .single();

  if (error) throw error;

  const entry = toLedgerEntry(data as DbLedger);
  const dashboard = await getDashboard();

  return { ok: true, entry, dashboard };
}

export async function updateLedgerEntry(
  id: string,
  input: UpdateLedgerInput,
): Promise<
  | { ok: true; entry: LedgerEntry; dashboard: InventoryDashboard }
  | { ok: false; reason: string }
> {
  if (input.quantity <= 0) return { ok: false, reason: "invalid-quantity" };

  if (shouldUseLocalStore()) {
    return updateLedgerEntryLocal(id, input);
  }

  const supabaseServer = getSupabaseServer();
  const resolvedMaterialId = await ensureMaterialForInput(input.materialId, input.customMaterialName);
  if (!resolvedMaterialId) return { ok: false, reason: "material-not-found" };

  const allEntries = await listLedger({ limit: 5000 });
  const existing = allEntries.find((entry) => entry.id === id);
  if (!existing) return { ok: false, reason: "entry-not-found" };

  const replacement: LedgerEntry = {
    ...existing,
    materialId: resolvedMaterialId,
    type: input.type,
    quantity: input.quantity,
    unit: input.unit,
    itemSpec: input.itemSpec,
    zone: input.zone,
    note: input.note,
    billImageUrl: input.billImageUrl,
    createdBy: input.createdBy,
  };

  if (!validateWithReplacement(allEntries, existing, replacement)) {
    return { ok: false, reason: "negative-stock-blocked" };
  }

  const payload = {
    material_id: resolvedMaterialId,
    movement_type: input.type,
    quantity: input.quantity,
    unit: input.unit,
    item_spec: input.itemSpec ?? null,
    zone: input.zone,
    note: input.note ?? null,
    bill_image_url: input.billImageUrl ?? null,
    created_by: input.createdBy,
  };

  const { data, error } = await supabaseServer
    .from("ledger_entries")
    .update(payload as never)
    .eq("id", id)
    .select(
      "id,material_id,movement_type,quantity,unit,item_spec,zone,note,bill_image_url,created_at,created_by,idempotency_key,materials(name)",
    )
    .single();

  if (error) throw error;

  const entry = toLedgerEntry(data as DbLedger);
  const dashboard = await getDashboard();
  return { ok: true, entry, dashboard };
}

export async function deleteLedgerEntry(
  id: string,
): Promise<{ ok: true; dashboard: InventoryDashboard } | { ok: false; reason: string }> {
  if (shouldUseLocalStore()) {
    return deleteLedgerEntryLocal(id);
  }

  const supabaseServer = getSupabaseServer();
  const allEntries = await listLedger({ limit: 5000 });
  const existing = allEntries.find((entry) => entry.id === id);
  if (!existing) return { ok: false, reason: "entry-not-found" };

  if (!validateAfterDelete(allEntries, existing)) {
    return { ok: false, reason: "negative-stock-blocked" };
  }

  const { error } = await supabaseServer.from("ledger_entries").delete().eq("id", id);
  if (error) throw error;

  return { ok: true, dashboard: await getDashboard() };
}

export async function uploadBillImage(fileName: string, bytes: Uint8Array, contentType: string) {
  return uploadToCloudinary(fileName, bytes, contentType);
}
