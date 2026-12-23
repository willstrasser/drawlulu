import { put } from "@vercel/blob";
import { AI_GATEWAY_URL, aiGatewayCredential } from "@/lib/ai-gateway";

// Cheap and fast on purpose: wonky images are part of the fun. 768px is
// plenty for the ~400px game view and keeps stored files small (~300KB).
const IMAGE_MODEL = "bfl/flux-3-image-klein";
const IMAGE_SIZE = "768x768";

/**
 * Generates an image through Vercel AI Gateway and stores it in Vercel Blob.
 * The Gateway returns image data rather than a hosted URL, so the image is
 * uploaded to the public drawlulu-images store; returns its public URL.
 */
export async function generateImage(
  prompt: string,
  name: string,
): Promise<string> {
  const res = await fetch(`${AI_GATEWAY_URL}/v1/images/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await aiGatewayCredential()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: IMAGE_MODEL,
      prompt,
      n: 1,
      size: IMAGE_SIZE,
    }),
  });
  if (!res.ok) {
    throw new Error(
      `AI Gateway image generation failed: ${res.status} ${await res.text()}`,
    );
  }
  const body = (await res.json()) as { data?: { b64_json?: string }[] };
  const b64 = body.data?.[0]?.b64_json;
  if (!b64) throw new Error("AI Gateway returned no image data");

  const blob = await put(`prompts/${name}.png`, Buffer.from(b64, "base64"), {
    access: "public",
    contentType: "image/png",
    addRandomSuffix: true,
  });
  return blob.url;
}
