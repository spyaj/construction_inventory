import { getDashboard, listMaterials } from "@/lib/inventory/repository";

export async function GET() {
  try {
    const [dashboard, materials] = await Promise.all([getDashboard(), listMaterials()]);

    return Response.json({
      ok: true,
      dashboard,
      materials,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return Response.json({ ok: false, reason: message }, { status: 500 });
  }
}
