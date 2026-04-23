"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
    extractBillPendingFileName,
    stripBillPendingMarker,
} from "@/lib/inventory/bill-status";
import { LedgerEntry, LedgerType, Material, ProjectZone, Unit, UserRole } from "@/lib/inventory/types";

const movementOptions: Array<{ label: string; value: "all" | LedgerType }> = [
    { label: "All", value: "all" },
    { label: "Receive", value: "receipt" },
    { label: "Issue", value: "issue" },
    { label: "Consumption", value: "consumption" },
    { label: "Return", value: "return" },
    { label: "Adjustment +", value: "adjustment-plus" },
    { label: "Adjustment -", value: "adjustment-minus" },
];

const entryTypeOptions = movementOptions.filter(
    (item): item is { label: string; value: LedgerType } => item.value !== "all",
);

const zones: ProjectZone[] = [
    "site-store",
    "foundation",
    "columns-beams",
    "walls",
    "slabs",
    "roof",
];

const units: Unit[] = ["bag", "kg", "ton", "piece", "m3", "bundle"];
const roles: UserRole[] = ["storekeeper", "site-engineer", "admin"];
const CUSTOM_MATERIAL_VALUE = "__custom_material__";
const CUSTOM_UNIT_VALUE = "__custom_unit__";

type EditFormState = {
    id: string;
    materialId: string;
    customMaterialName: string;
    type: LedgerType;
    quantity: string;
    unit: Unit;
    customUnit: string;
    itemSpec: string;
    zone: ProjectZone;
    createdBy: UserRole;
    note: string;
    billImageUrl: string;
};

function formatDate(value: string) {
    return new Intl.DateTimeFormat("en-NP", {
        dateStyle: "medium",
        timeStyle: "short",
    }).format(new Date(value));
}

function isKnownUnit(value: string) {
    return units.includes(value as Unit);
}

export default function TransactionsPage() {
    const [materials, setMaterials] = useState<Material[]>([]);
    const [entries, setEntries] = useState<LedgerEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [editing, setEditing] = useState<EditFormState | null>(null);

    const [filters, setFilters] = useState({
        materialId: "all",
        type: "all" as "all" | LedgerType,
        from: "",
        to: "",
    });

    useEffect(() => {
        const loadMaterials = async () => {
            const response = await fetch("/api/inventory/dashboard", { cache: "no-store" });
            if (!response.ok) return;
            const payload = (await response.json()) as { ok: true; materials: Material[] };
            setMaterials(payload.materials ?? []);
        };

        void loadMaterials();
    }, []);

    useEffect(() => {
        const loadEntries = async () => {
            setLoading(true);
            setError(null);
            try {
                const params = new URLSearchParams();
                if (filters.materialId !== "all") params.set("materialId", filters.materialId);
                if (filters.type !== "all") params.set("type", filters.type);
                if (filters.from) params.set("from", new Date(filters.from).toISOString());
                if (filters.to) params.set("to", new Date(filters.to).toISOString());

                const response = await fetch(`/api/inventory/ledger?${params.toString()}`, {
                    cache: "no-store",
                });

                if (!response.ok) {
                    try {
                        const body = (await response.json()) as { reason?: string; error?: string };
                        throw new Error(body.reason || body.error || "Failed to load inventory data");
                    } catch {
                        throw new Error("Failed to load inventory data");
                    }
                }

                const payload = (await response.json()) as { ok: true; entries: LedgerEntry[] };
                setEntries(payload.entries ?? []);
            } catch (err) {
                setError(err instanceof Error ? err.message : "Unknown error");
            } finally {
                setLoading(false);
            }
        };

        void loadEntries();
    }, [filters]);

    const stats = useMemo(() => {
        const incoming = entries
            .filter((entry) => ["receipt", "return", "adjustment-plus"].includes(entry.type))
            .reduce((sum, entry) => sum + entry.quantity, 0);

        const outgoing = entries
            .filter((entry) => ["issue", "consumption", "adjustment-minus"].includes(entry.type))
            .reduce((sum, entry) => sum + entry.quantity, 0);

        return { incoming, outgoing, count: entries.length };
    }, [entries]);

    function startEdit(entry: LedgerEntry) {
        const hasKnownMaterial = materials.some((item) => item.id === entry.materialId);
        const hasKnownUnit = isKnownUnit(entry.unit);

        setEditing({
            id: entry.id,
            materialId: hasKnownMaterial ? entry.materialId : CUSTOM_MATERIAL_VALUE,
            customMaterialName: hasKnownMaterial ? "" : (entry.materialName || entry.materialId),
            type: entry.type,
            quantity: String(entry.quantity),
            unit: hasKnownUnit ? entry.unit : CUSTOM_UNIT_VALUE,
            customUnit: hasKnownUnit ? "" : entry.unit,
            itemSpec: entry.itemSpec || "",
            zone: entry.zone,
            createdBy: entry.createdBy,
            note: stripBillPendingMarker(entry.note) || "",
            billImageUrl: entry.billImageUrl || "",
        });
    }

    async function submitEdit() {
        if (!editing) return;

        const quantity = Number(editing.quantity);
        if (!Number.isFinite(quantity) || quantity <= 0) {
            setError("Quantity must be a positive number");
            return;
        }

        const useCustomMaterial = editing.materialId === CUSTOM_MATERIAL_VALUE;
        const customMaterialName = editing.customMaterialName.trim();
        if (useCustomMaterial && !customMaterialName) {
            setError("Please enter a custom material name");
            return;
        }

        const useCustomUnit = editing.unit === CUSTOM_UNIT_VALUE;
        const customUnit = editing.customUnit.trim();
        if (useCustomUnit && !customUnit) {
            setError("Please enter a custom unit");
            return;
        }

        const resolvedMaterialId = useCustomMaterial
            ? `MAT-CUSTOM-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
            : editing.materialId;
        const resolvedUnit = useCustomUnit ? customUnit : editing.unit;

        setSaving(true);
        setError(null);

        try {
            const response = await fetch("/api/inventory/transactions", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: editing.id,
                    materialId: resolvedMaterialId,
                    customMaterialName: useCustomMaterial ? customMaterialName : undefined,
                    type: editing.type,
                    quantity,
                    unit: resolvedUnit,
                    itemSpec: editing.itemSpec.trim() || undefined,
                    zone: editing.zone,
                    createdBy: editing.createdBy,
                    note: editing.note.trim() || undefined,
                    billImageUrl: editing.billImageUrl.trim() || undefined,
                }),
            });

            const body = (await response.json()) as { ok?: boolean; reason?: string };
            if (!response.ok || body.ok === false) {
                throw new Error(body.reason || "Failed to update entry");
            }

            setEditing(null);
            setFilters((prev) => ({ ...prev }));
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to update entry");
        } finally {
            setSaving(false);
        }
    }

    async function removeEntry(id: string) {
        const confirmed = window.confirm("Delete this inventory transaction?");
        if (!confirmed) return;

        setSaving(true);
        setError(null);

        try {
            const response = await fetch("/api/inventory/transactions", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id }),
            });

            const body = (await response.json()) as { ok?: boolean; reason?: string };
            if (!response.ok || body.ok === false) {
                throw new Error(body.reason || "Failed to delete entry");
            }

            if (editing?.id === id) {
                setEditing(null);
            }

            setFilters((prev) => ({ ...prev }));
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to delete entry");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,#efe8d6_0%,#f8f5ea_45%,#ffffff_100%)] text-stone-900">
            <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-10">
                <header className="rounded-3xl border border-stone-200 bg-white/90 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-orange-800">
                                Inventory Data Explorer
                            </p>
                            <h1 className="mt-1 text-2xl font-bold">All Incoming and Outgoing Transactions</h1>
                        </div>
                        <Link
                            href="/"
                            className="rounded-xl border border-orange-800 px-4 py-2 text-sm font-semibold text-orange-800 transition hover:bg-orange-50"
                        >
                            Back to Dashboard
                        </Link>
                    </div>
                </header>

                <section className="mt-5 rounded-3xl border border-stone-200 bg-white p-5">
                    <h2 className="text-lg font-semibold">Filters</h2>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <label className="grid gap-1 text-sm font-medium">
                            Item
                            <select
                                className="rounded-xl border border-stone-300 px-3 py-2"
                                value={filters.materialId}
                                onChange={(event) =>
                                    setFilters((prev) => ({ ...prev, materialId: event.target.value }))
                                }
                            >
                                <option value="all">All items</option>
                                {materials.map((material) => (
                                    <option key={material.id} value={material.id}>
                                        {material.name}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label className="grid gap-1 text-sm font-medium">
                            Movement Type
                            <select
                                className="rounded-xl border border-stone-300 px-3 py-2"
                                value={filters.type}
                                onChange={(event) =>
                                    setFilters((prev) => ({ ...prev, type: event.target.value as typeof filters.type }))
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
                            From
                            <input
                                type="datetime-local"
                                className="rounded-xl border border-stone-300 px-3 py-2"
                                value={filters.from}
                                onChange={(event) => setFilters((prev) => ({ ...prev, from: event.target.value }))}
                            />
                        </label>

                        <label className="grid gap-1 text-sm font-medium">
                            To
                            <input
                                type="datetime-local"
                                className="rounded-xl border border-stone-300 px-3 py-2"
                                value={filters.to}
                                onChange={(event) => setFilters((prev) => ({ ...prev, to: event.target.value }))}
                            />
                        </label>
                    </div>
                </section>

                {error && (
                    <section className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        {error}
                    </section>
                )}

                <section className="mt-4 grid gap-3 sm:grid-cols-3">
                    <article className="rounded-2xl border border-stone-200 bg-white px-4 py-4">
                        <p className="text-xs uppercase tracking-wider text-stone-600">Rows</p>
                        <p className="mt-2 text-2xl font-bold">{stats.count}</p>
                    </article>
                    <article className="rounded-2xl border border-stone-200 bg-white px-4 py-4">
                        <p className="text-xs uppercase tracking-wider text-stone-600">Incoming Qty (raw)</p>
                        <p className="mt-2 text-2xl font-bold text-emerald-700">{stats.incoming}</p>
                    </article>
                    <article className="rounded-2xl border border-stone-200 bg-white px-4 py-4">
                        <p className="text-xs uppercase tracking-wider text-stone-600">Outgoing Qty (raw)</p>
                        <p className="mt-2 text-2xl font-bold text-red-700">{stats.outgoing}</p>
                    </article>
                </section>

                <section className="mt-4 rounded-3xl border border-stone-200 bg-white p-4 sm:p-6">
                    <h2 className="text-lg font-semibold">Transaction Details</h2>
                    <p className="mt-1 text-sm text-stone-600">
                        Filter by time, item, or movement. Each row includes specification and bill image link.
                    </p>

                    <div className="mt-4 overflow-auto rounded-2xl border border-stone-100">
                        {editing && (
                            <div className="border-b border-stone-200 bg-stone-50 p-4">
                                <p className="text-sm font-semibold text-stone-700">Editing transaction {editing.id}</p>
                                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                                    <select
                                        className="rounded-lg border border-stone-300 px-2 py-1"
                                        value={editing.materialId}
                                        onChange={(event) =>
                                            setEditing((prev) => (prev ? { ...prev, materialId: event.target.value } : prev))
                                        }
                                    >
                                        {materials.map((material) => (
                                            <option key={material.id} value={material.id}>
                                                {material.name}
                                            </option>
                                        ))}
                                        <option value={CUSTOM_MATERIAL_VALUE}>+ Add custom material</option>
                                    </select>
                                    {editing.materialId === CUSTOM_MATERIAL_VALUE && (
                                        <input
                                            className="rounded-lg border border-stone-300 px-2 py-1"
                                            value={editing.customMaterialName}
                                            onChange={(event) =>
                                                setEditing((prev) =>
                                                    prev ? { ...prev, customMaterialName: event.target.value } : prev,
                                                )
                                            }
                                            placeholder="Custom material name"
                                        />
                                    )}
                                    <select
                                        className="rounded-lg border border-stone-300 px-2 py-1"
                                        value={editing.type}
                                        onChange={(event) =>
                                            setEditing((prev) =>
                                                prev ? { ...prev, type: event.target.value as LedgerType } : prev,
                                            )
                                        }
                                    >
                                        {entryTypeOptions.map((option) => (
                                            <option key={option.value} value={option.value}>
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                    <input
                                        className="rounded-lg border border-stone-300 px-2 py-1"
                                        value={editing.quantity}
                                        inputMode="decimal"
                                        onChange={(event) =>
                                            setEditing((prev) => (prev ? { ...prev, quantity: event.target.value } : prev))
                                        }
                                        placeholder="Quantity"
                                    />
                                    <select
                                        className="rounded-lg border border-stone-300 px-2 py-1"
                                        value={editing.unit}
                                        onChange={(event) =>
                                            setEditing((prev) => (prev ? { ...prev, unit: event.target.value as Unit } : prev))
                                        }
                                    >
                                        {units.map((unit) => (
                                            <option key={unit} value={unit}>
                                                {unit}
                                            </option>
                                        ))}
                                        <option value={CUSTOM_UNIT_VALUE}>+ Add custom unit</option>
                                    </select>
                                    {editing.unit === CUSTOM_UNIT_VALUE && (
                                        <input
                                            className="rounded-lg border border-stone-300 px-2 py-1"
                                            value={editing.customUnit}
                                            onChange={(event) =>
                                                setEditing((prev) =>
                                                    prev ? { ...prev, customUnit: event.target.value } : prev,
                                                )
                                            }
                                            placeholder="Custom unit"
                                        />
                                    )}
                                    <input
                                        className="rounded-lg border border-stone-300 px-2 py-1"
                                        value={editing.itemSpec}
                                        onChange={(event) =>
                                            setEditing((prev) => (prev ? { ...prev, itemSpec: event.target.value } : prev))
                                        }
                                        placeholder="Item spec"
                                    />
                                    <select
                                        className="rounded-lg border border-stone-300 px-2 py-1"
                                        value={editing.zone}
                                        onChange={(event) =>
                                            setEditing((prev) =>
                                                prev ? { ...prev, zone: event.target.value as ProjectZone } : prev,
                                            )
                                        }
                                    >
                                        {zones.map((zone) => (
                                            <option key={zone} value={zone}>
                                                {zone}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        className="rounded-lg border border-stone-300 px-2 py-1"
                                        value={editing.createdBy}
                                        onChange={(event) =>
                                            setEditing((prev) =>
                                                prev ? { ...prev, createdBy: event.target.value as UserRole } : prev,
                                            )
                                        }
                                    >
                                        {roles.map((role) => (
                                            <option key={role} value={role}>
                                                {role}
                                            </option>
                                        ))}
                                    </select>
                                    <input
                                        className="rounded-lg border border-stone-300 px-2 py-1"
                                        value={editing.note}
                                        onChange={(event) =>
                                            setEditing((prev) => (prev ? { ...prev, note: event.target.value } : prev))
                                        }
                                        placeholder="Note"
                                    />
                                    <input
                                        className="rounded-lg border border-stone-300 px-2 py-1 sm:col-span-2"
                                        value={editing.billImageUrl}
                                        onChange={(event) =>
                                            setEditing((prev) =>
                                                prev ? { ...prev, billImageUrl: event.target.value } : prev,
                                            )
                                        }
                                        placeholder="Bill image URL (optional)"
                                    />
                                </div>
                                <div className="mt-3 flex gap-2">
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => void submitEdit()}
                                        className="rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                                    >
                                        Save Edit
                                    </button>
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => setEditing(null)}
                                        className="rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold"
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        )}

                        <table className="w-full min-w-225 text-left text-sm">
                            <thead className="sticky top-0 bg-stone-100">
                                <tr>
                                    <th className="px-3 py-2">Time</th>
                                    <th className="px-3 py-2">Item</th>
                                    <th className="px-3 py-2">Type</th>
                                    <th className="px-3 py-2">Qty</th>
                                    <th className="px-3 py-2">Spec</th>
                                    <th className="px-3 py-2">Zone</th>
                                    <th className="px-3 py-2">By</th>
                                    <th className="px-3 py-2">Note</th>
                                    <th className="px-3 py-2">Bill</th>
                                    <th className="px-3 py-2">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {!loading && entries.length === 0 && (
                                    <tr>
                                        <td colSpan={10} className="px-3 py-8 text-center text-stone-500">
                                            No rows for selected filters.
                                        </td>
                                    </tr>
                                )}

                                {entries.map((entry) => {
                                    const pendingFile = extractBillPendingFileName(entry.note);
                                    const cleanNote = stripBillPendingMarker(entry.note);

                                    return (
                                        <tr key={entry.id} className="border-t border-stone-100">
                                            <td className="px-3 py-2">{formatDate(entry.createdAt)}</td>
                                            <td className="px-3 py-2">{entry.materialName || entry.materialId}</td>
                                            <td className="px-3 py-2">{entry.type}</td>
                                            <td className="px-3 py-2">
                                                {entry.quantity} {entry.unit}
                                            </td>
                                            <td className="px-3 py-2">{entry.itemSpec || "-"}</td>
                                            <td className="px-3 py-2">{entry.zone}</td>
                                            <td className="px-3 py-2">{entry.createdBy}</td>
                                            <td className="px-3 py-2">{cleanNote || "-"}</td>
                                            <td className="px-3 py-2">
                                                {entry.billImageUrl ? (
                                                    <a
                                                        className="inline-block max-w-44 break-all rounded-md bg-orange-50 px-2 py-1 font-semibold text-orange-800 underline"
                                                        href={entry.billImageUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                    >
                                                        View
                                                    </a>
                                                ) : pendingFile ? (
                                                    <span className="font-semibold text-amber-700" title={pendingFile}>
                                                        Pending
                                                    </span>
                                                ) : (
                                                    "-"
                                                )}
                                            </td>
                                            <td className="px-3 py-2">
                                                <div className="flex gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={saving}
                                                        onClick={() => startEdit(entry)}
                                                        className="rounded-md border border-stone-300 px-2 py-1 text-xs font-semibold"
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={saving}
                                                        onClick={() => void removeEntry(entry.id)}
                                                        className="rounded-md border border-red-300 px-2 py-1 text-xs font-semibold text-red-700"
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </section>
            </main>
        </div>
    );
}
