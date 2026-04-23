import { createHash } from "crypto";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing ${name} environment variable.`);
  }
  return value;
}

export async function uploadToCloudinary(key: string, body: Uint8Array, contentType: string) {
  const cloudName = requireEnv("CLOUDINARY_CLOUD_NAME");
  const apiKey = requireEnv("CLOUDINARY_API_KEY");
  const apiSecret = requireEnv("CLOUDINARY_API_SECRET");

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHash("sha1").update(`timestamp=${timestamp}${apiSecret}`).digest("hex");

  const bytes = Buffer.from(body);
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: contentType }), key);
  form.append("api_key", apiKey);
  form.append("timestamp", timestamp);
  form.append("signature", signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: "POST",
    body: form,
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Cloudinary upload failed: ${response.status} ${details}`);
  }

  const result = await response.json();
  if (!result.secure_url) {
    throw new Error("Cloudinary upload response did not include a secure_url.");
  }

  return result.secure_url as string;
}
