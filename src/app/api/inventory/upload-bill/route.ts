import { uploadBillImage } from "@/lib/inventory/repository";

export async function POST(req: Request) {
  const formData = await req.formData();
  const file = formData.get("bill") as File | null;

  if (!file) {
    return Response.json({ ok: false, reason: "missing-file" }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const extension = file.name.split(".").pop() || "jpg";
  const safeExt = extension.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `bill-${Date.now()}-${Math.random().toString(16).slice(2)}.${safeExt}`;

  try {
    const publicUrl = await uploadBillImage(path, bytes, file.type || "image/jpeg");
    return Response.json({ ok: true, url: publicUrl });
  } catch (error) {
    return Response.json({
      ok: true,
      pendingUpload: true,
      reason: error instanceof Error ? error.message : "upload-failed",
    });
  }
}
