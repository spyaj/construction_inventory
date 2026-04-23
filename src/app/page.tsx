"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CreateLedgerInput,
  InventoryDashboard,
  LedgerEntry,
  LedgerType,
  Material,
  ProjectZone,
  Unit,
  UserRole,
} from "@/lib/inventory/types";
import {
  appendBillPendingMarker,
  extractBillPendingFileName,
} from "@/lib/inventory/bill-status";

type DashboardPayload = {
  ok: true;
  dashboard: InventoryDashboard;
  materials: Material[];
};

type QueueItem = CreateLedgerInput;

const QUEUE_KEY = "inventory-offline-queue-v1";

const movementOptions: { value: LedgerType; label: string }[] = [
  { value: "receipt", label: "Receive" },
  { value: "issue", label: "Issue" },
  { value: "consumption", label: "Consumption" },
  { value: "return", label: "Return" },
  { value: "adjustment-plus", label: "Adjustment +" },
  { value: "adjustment-minus", label: "Adjustment -" },
];

const zones: ProjectZone[] = [
  "site-store",
  "foundation",
  "columns-beams",
  "walls",
  "slabs",
  "roof",
];

const roles: UserRole[] = ["storekeeper", "site-engineer", "admin"];
const units: Unit[] = ["bag", "kg", "ton", "piece", "m3", "bundle"];
const CUSTOM_MATERIAL_VALUE = "__custom_material__";
const CUSTOM_UNIT_VALUE = "__custom_unit__";

function queueFromStorage(): QueueItem[] {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem(QUEUE_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as QueueItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistQueue(queue: QueueItem[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

function labelTime(value: string) {
  return new Intl.DateTimeFormat("en-NP", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function Home() {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [dashboard, setDashboard] = useState<InventoryDashboard | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>(() => queueFromStorage());
  const [online, setOnline] = useState(() => {
    if (typeof window === "undefined") return true;
    return navigator.onLine;
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [billFile, setBillFile] = useState<File | null>(null);

  const [form, setForm] = useState({
    materialId: "",
    customMaterialName: "",
    type: "receipt" as LedgerType,
    quantity: "",
    unit: "bag" as Unit,
    customUnit: "",
    itemSpec: "",
    zone: "site-store" as ProjectZone,
    createdBy: "storekeeper" as UserRole,
    note: "",
  });

  const refreshDashboard = useCallback(async () => {
    const response = await fetch("/api/inventory/dashboard", { cache: "no-store" });
    if (!response.ok) {
      try {
        const body = (await response.json()) as { reason?: string; error?: string };
        throw new Error(body.reason || body.error || "Failed to load dashboard");
      } catch {
        throw new Error("Failed to load dashboard");
      }
    }

    const payload = (await response.json()) as DashboardPayload;
    setMaterials(payload.materials);
    setDashboard(payload.dashboard);

    if (!form.materialId && payload.materials.length > 0) {
      setForm((prev) => ({ ...prev, materialId: payload.materials[0].id }));
    }
  }, [form.materialId]);

  const flushQueue = useCallback(async () => {
    if (!navigator.onLine) return;

    const pending = queueFromStorage();
    if (!pending.length) {
      setQueue([]);
      return;
    }

    const remaining: QueueItem[] = [];

    for (const item of pending) {
      const normalized = {
        ...item,
        unit: item.unit || ("bag" as Unit),
      };

      const response = await fetch("/api/inventory/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(normalized),
      });

      if (!response.ok) {
        remaining.push(item);
      }
    }

    persistQueue(remaining);
    setQueue(remaining);
    await refreshDashboard();
  }, [refreshDashboard]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void flushQueue();
    };

    const onOffline = () => setOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const init = async () => {
      setLoading(true);
      setError(null);
      try {
        await refreshDashboard();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unknown error");
      } finally {
        setLoading(false);
      }
    };

    void init();

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [flushQueue, refreshDashboard]);

  const sortedBalances = useMemo(() => {
    if (!dashboard) return [];
    return [...dashboard.balances].sort((a, b) => a.available - b.available);
  }, [dashboard]);

  const submitMovement = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const quantity = Number(form.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setSaving(false);
      setError("Quantity must be a positive number");
      return;
    }

    if (!form.materialId) {
      setSaving(false);
      setError("Please select a material.");
      return;
    }

    const useCustomMaterial = form.materialId === CUSTOM_MATERIAL_VALUE;
    const customMaterialName = form.customMaterialName.trim();
    if (useCustomMaterial && !customMaterialName) {
      setSaving(false);
      setError("Please enter a custom material name.");
      return;
    }

    const useCustomUnit = form.unit === CUSTOM_UNIT_VALUE;
    const customUnit = form.customUnit.trim();
    if (useCustomUnit && !customUnit) {
      setSaving(false);
      setError("Please enter a custom unit.");
      return;
    }

    const resolvedMaterialId = useCustomMaterial
      ? `MAT-CUSTOM-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
      : form.materialId;
    const resolvedUnit = useCustomUnit ? customUnit : form.unit;

    let billImageUrl: string | undefined;
    let noteWithFallback = form.note.trim() || undefined;
    let pendingBillFileName: string | undefined;

    if (billFile) {
      if (!online) {
        pendingBillFileName = billFile.name;
      } else {
        try {
          const uploadForm = new FormData();
          uploadForm.append("bill", billFile);
          const uploadResponse = await fetch("/api/inventory/upload-bill", {
            method: "POST",
            body: uploadForm,
          });

          if (uploadResponse.ok) {
            const uploadResult = (await uploadResponse.json()) as {
              ok: boolean;
              url?: string;
              pendingUpload?: boolean;
            };

            if (uploadResult.pendingUpload) {
              pendingBillFileName = billFile.name;
            } else {
              billImageUrl = uploadResult.url;
            }
          } else {
            pendingBillFileName = billFile.name;
          }
        } catch {
          pendingBillFileName = billFile.name;
        }
      }
    }

    if (pendingBillFileName) {
      noteWithFallback = appendBillPendingMarker(noteWithFallback, pendingBillFileName);
      setNotice(
        `Transaction saved with pending bill upload (${pendingBillFileName}). Upload can be retried later.`,
      );
    }

    const payload: QueueItem = {
      materialId: resolvedMaterialId,
      customMaterialName: useCustomMaterial ? customMaterialName : undefined,
      type: form.type,
      quantity,
      unit: resolvedUnit,
      itemSpec: form.itemSpec.trim() || undefined,
      zone: form.zone,
      note: noteWithFallback,
      billImageUrl,
      createdBy: form.createdBy,
      idempotencyKey: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    };

    try {
      if (navigator.onLine) {
        const response = await fetch("/api/inventory/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const failed = await response.json();
          throw new Error(failed.reason || "Save failed");
        }

        await refreshDashboard();
      } else {
        const next = [...queueFromStorage(), payload];
        persistQueue(next);
        setQueue(next);
      }

      setForm((prev) => ({
        ...prev,
        quantity: "",
        note: "",
        itemSpec: "",
        customMaterialName: "",
        customUnit: "",
      }));
      setBillFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  const quickCards = dashboard
    ? [
      { label: "Low Stock", value: dashboard.lowStockCount },
      { label: "Tracked Materials", value: dashboard.materialsTracked },
      { label: "Today Movements", value: dashboard.todayMovementCount },
      { label: "Pending Sync", value: queue.length },
    ]
    : [];

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,#efe8d6_0%,#f8f5ea_45%,#ffffff_100%)] text-stone-900">
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-10">
        <header className="rounded-3xl border border-stone-200 bg-white/80 p-5 backdrop-blur-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.28em] text-orange-800">
            Hotel Construction Inventory
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-bold leading-tight sm:text-3xl">
              Site Material Control Panel
            </h1>
            <div className="flex items-center gap-2">
              <Link
                href="/transactions"
                className="rounded-xl border border-orange-800 px-4 py-2 text-sm font-semibold text-orange-800 transition hover:bg-orange-50"
              >
                View All Data
              </Link>
              <button
                type="button"
                onClick={() => void flushQueue()}
                className="rounded-xl bg-orange-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-orange-700"
              >
                Sync Pending ({queue.length})
              </button>
            </div>
          </div>
          <p className="mt-2 text-sm text-stone-700">
            Region: Nepal | Scope: Building Materials Only | Status: {online ? "Online" : "Offline"}
          </p>
        </header>

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {notice && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {notice}
          </div>
        )}

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {quickCards.map((card) => (
            <article
              key={card.label}
              className="rounded-2xl border border-stone-200 bg-white px-4 py-4 shadow-sm"
            >
              <p className="text-xs uppercase tracking-wider text-stone-600">{card.label}</p>
              <p className="mt-2 text-2xl font-bold text-stone-900">{card.value}</p>
            </article>
          ))}
        </section>

        <section className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
          <article className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">Quick Stock Movement</h2>
            <p className="mt-1 text-sm text-stone-600">
              Works on mobile with offline queue. Entries sync automatically when network returns.
            </p>

            <form className="mt-4 grid gap-3" onSubmit={submitMovement}>
              <label className="grid gap-1 text-sm font-medium">
                Material
                <select
                  className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                  value={form.materialId}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, materialId: event.target.value }))
                  }
                >
                  {materials.map((material) => (
                    <option key={material.id} value={material.id}>
                      {material.name}
                    </option>
                  ))}
                  <option value={CUSTOM_MATERIAL_VALUE}>+ Add custom material</option>
                </select>
              </label>

              {form.materialId === CUSTOM_MATERIAL_VALUE && (
                <label className="grid gap-1 text-sm font-medium">
                  Custom Material Name
                  <input
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                    value={form.customMaterialName}
                    placeholder="e.g. Waterproof Chemical"
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, customMaterialName: event.target.value }))
                    }
                  />
                </label>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium">
                  Movement Type
                  <select
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                    value={form.type}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, type: event.target.value as LedgerType }))
                    }
                  >
                    {movementOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="grid gap-1 text-sm font-medium">
                  Quantity
                  <input
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                    value={form.quantity}
                    inputMode="decimal"
                    placeholder="e.g. 50"
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, quantity: event.target.value }))
                    }
                  />
                </label>

                <label className="grid gap-1 text-sm font-medium">
                  Unit
                  <select
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                    value={form.unit}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, unit: event.target.value as Unit }))
                    }
                  >
                    {units.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                    <option value={CUSTOM_UNIT_VALUE}>+ Add custom unit</option>
                  </select>
                </label>

                {form.unit === CUSTOM_UNIT_VALUE && (
                  <label className="grid gap-1 text-sm font-medium">
                    Custom Unit
                    <input
                      className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                      value={form.customUnit}
                      placeholder="e.g. drum"
                      onChange={(event) =>
                        setForm((prev) => ({ ...prev, customUnit: event.target.value }))
                      }
                    />
                  </label>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium">
                  Item Specification (Optional)
                  <input
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                    value={form.itemSpec}
                    placeholder="e.g. 50kg bag, 12mm rebar"
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, itemSpec: event.target.value }))
                    }
                  />
                </label>

                <label className="grid gap-1 text-sm font-medium">
                  Zone
                  <select
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                    value={form.zone}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, zone: event.target.value as ProjectZone }))
                    }
                  >
                    {zones.map((zone) => (
                      <option key={zone} value={zone}>
                        {zone}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="grid gap-1 text-sm font-medium">
                  Actor Role
                  <select
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                    value={form.createdBy}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, createdBy: event.target.value as UserRole }))
                    }
                  >
                    {roles.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium">
                  Bill Image (Optional)
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-orange-100 file:px-3 file:py-1 file:font-semibold file:text-orange-800"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      setBillFile(file);
                    }}
                  />
                </label>

                <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
                  Save image of supplier bill/challan with incoming stock record.
                  {billFile ? ` Selected: ${billFile.name}` : ""}
                </div>
              </div>

              <label className="grid gap-1 text-sm font-medium">
                Note
                <textarea
                  className="min-h-20 rounded-xl border border-stone-300 bg-white px-3 py-2"
                  placeholder="Delivery challan, usage reason, variance cause"
                  value={form.note}
                  onChange={(event) => setForm((prev) => ({ ...prev, note: event.target.value }))}
                />
              </label>

              <button
                disabled={saving || loading}
                className="mt-1 rounded-xl bg-stone-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:bg-stone-400"
                type="submit"
              >
                {saving ? "Saving..." : online ? "Save Movement" : "Queue Offline Movement"}
              </button>
            </form>
          </article>

          <article className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">Current Stock Snapshot</h2>
            <p className="mt-1 text-sm text-stone-600">Sorted by lowest available stock.</p>
            <div className="mt-4 max-h-105 overflow-auto rounded-2xl border border-stone-100">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-stone-100">
                  <tr>
                    <th className="px-3 py-2">Material</th>
                    <th className="px-3 py-2">Available</th>
                    <th className="px-3 py-2">Min</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedBalances.map((row) => {
                    const low = row.available <= row.minimumStock;
                    return (
                      <tr key={row.materialId} className="border-t border-stone-100">
                        <td className="px-3 py-2">{row.materialName}</td>
                        <td className="px-3 py-2 font-semibold">
                          {row.available} {row.unit}
                        </td>
                        <td className="px-3 py-2">
                          {row.minimumStock} {row.unit}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded-full px-2 py-1 text-xs font-semibold ${low
                              ? "bg-red-100 text-red-700"
                              : "bg-emerald-100 text-emerald-700"
                              }`}
                          >
                            {low ? "Low" : "Healthy"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </article>
        </section>

        <section className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="text-lg font-semibold">Recent Ledger Entries</h2>
          <p className="mt-1 text-sm text-stone-600">
            Immutable movement log for site audit and daily reconciliation.
          </p>
          <div className="mt-4 grid gap-3">
            {dashboard?.recentEntries.map((entry: LedgerEntry) => (
              <article
                key={entry.id}
                className="grid gap-2 rounded-2xl border border-stone-200 p-3 sm:grid-cols-[1.3fr_1fr_1fr_1fr] sm:items-center"
              >
                <div>
                  <p className="font-semibold">{entry.type}</p>
                  <p className="text-xs text-stone-500">{labelTime(entry.createdAt)}</p>
                </div>
                <p className="text-sm">Material: {entry.materialId}</p>
                <p className="text-sm">Qty: {entry.quantity} {entry.unit}</p>
                <p className="text-sm">Zone: {entry.zone}</p>
                <p className="text-sm">Spec: {entry.itemSpec || "-"}</p>
                {entry.billImageUrl ? (
                  <a
                    href={entry.billImageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-fit rounded-md bg-orange-50 px-2 py-1 text-sm font-semibold text-orange-800 underline break-all"
                  >
                    View Bill
                  </a>
                ) : extractBillPendingFileName(entry.note) ? (
                  <p className="text-sm font-semibold text-amber-700">Bill upload pending</p>
                ) : (
                  <p className="text-sm text-stone-500">No bill image</p>
                )}
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
