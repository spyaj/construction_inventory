import { listLedger } from "@/lib/inventory/repository";
import { LedgerType } from "@/lib/inventory/types";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);

    const materialId = searchParams.get("materialId") || undefined;
    const type = (searchParams.get("type") as LedgerType | null) || undefined;
    const from = searchParams.get("from") || undefined;
    const to = searchParams.get("to") || undefined;

    const entries = await listLedger({
      materialId,
      type,
      from,
      to,
      limit: 1000,
    });

    return Response.json({ ok: true, entries });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return Response.json({ ok: false, reason: message }, { status: 500 });
  }
}
