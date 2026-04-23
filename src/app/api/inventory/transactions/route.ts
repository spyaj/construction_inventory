import {
  createLedgerEntry,
  deleteLedgerEntry,
  updateLedgerEntry,
} from "@/lib/inventory/repository";
import { CreateLedgerInput, LedgerEntry } from "@/lib/inventory/types";

export async function POST(req: Request) {
  try {
    const payload = (await req.json()) as Partial<CreateLedgerInput>;
    const hasMaterial = Boolean(payload.materialId) || Boolean(payload.customMaterialName?.trim());

    if (
      !hasMaterial ||
      !payload.type ||
      typeof payload.quantity !== "number" ||
      !payload.unit ||
      !payload.zone ||
      !payload.createdBy ||
      !payload.idempotencyKey
    ) {
      return Response.json({ ok: false, reason: "invalid-request" }, { status: 400 });
    }

    const result = await createLedgerEntry({
      materialId: payload.materialId || "",
      customMaterialName: payload.customMaterialName,
      type: payload.type,
      quantity: payload.quantity,
      unit: payload.unit,
      itemSpec: payload.itemSpec,
      zone: payload.zone,
      note: payload.note,
      billImageUrl: payload.billImageUrl,
      createdBy: payload.createdBy,
      idempotencyKey: payload.idempotencyKey,
    });

    if (!result.ok && result.reason === "duplicate-idempotency-key") {
      return Response.json({ ok: true, deduped: true });
    }

    if (!result.ok) {
      return Response.json(result, { status: 400 });
    }

    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return Response.json({ ok: false, reason: message }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const payload = (await req.json()) as Partial<CreateLedgerInput & { id: string }>;
    const hasMaterial = Boolean(payload.materialId) || Boolean(payload.customMaterialName?.trim());

    if (
      !payload.id ||
      !hasMaterial ||
      !payload.type ||
      typeof payload.quantity !== "number" ||
      !payload.unit ||
      !payload.zone ||
      !payload.createdBy
    ) {
      return Response.json({ ok: false, reason: "invalid-request" }, { status: 400 });
    }

    const result = await updateLedgerEntry(payload.id, {
      materialId: payload.materialId || "",
      customMaterialName: payload.customMaterialName,
      type: payload.type as LedgerEntry["type"],
      quantity: payload.quantity,
      unit: payload.unit,
      itemSpec: payload.itemSpec,
      zone: payload.zone,
      note: payload.note,
      billImageUrl: payload.billImageUrl,
      createdBy: payload.createdBy,
    });

    if (!result.ok) {
      return Response.json(result, { status: 400 });
    }

    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return Response.json({ ok: false, reason: message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const payload = (await req.json()) as Partial<{ id: string }>;
    if (!payload.id) {
      return Response.json({ ok: false, reason: "invalid-request" }, { status: 400 });
    }

    const result = await deleteLedgerEntry(payload.id);
    if (!result.ok) {
      return Response.json(result, { status: 400 });
    }

    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return Response.json({ ok: false, reason: message }, { status: 500 });
  }
}
