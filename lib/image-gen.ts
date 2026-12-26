import { put } from "@vercel/blob";
import { AI_GATEWAY_URL, aiGatewayCredential } from "@/lib/ai-gateway";
import { detectImageType } from "@/lib/image-type";
import { log } from "@/lib/logger";

// Tried in order. Cheap and fast on purpose: wonky images are part of the
// fun. Flux Klein at 768px (plenty for the ~400px game view, ~300KB files)
// is the main model; Recraft Flash steps in when Klein's provider refuses a
// prompt (Black Forest Labs moderates brand logos, e.g. "double G
// monogram") or fails outright.
const IMAGE_MODELS = [
  { model: "bfl/flux-3-image-klein", size: "768x768" },
  { model: "recraft/recraft-v4.1-flash", size: "1024x1024" },
] as const;

// Without this, models letter the scene with words from the prompt (signs,
// labels, "Deutschland" on a jacket), which gives the answer away.
const NO_TEXT =
  " No text, letters, words, numbers, logos or captions anywhere in the image.";

/**
 * Generates an image through Vercel AI Gateway and stores it in Vercel Blob.
 * The Gateway returns image data rather than a hosted URL, so the image is
 * uploaded to the public drawlulu-images store; returns its public URL.
 */
export async function generateImage(
  prompt: string,
  name: string,
): Promise<string> {
  let lastError: unknown;
  for (const { model, size } of IMAGE_MODELS) {
    try {
      return await storeImage(await requestImage(model, size, prompt), name);
    } catch (error) {
      lastError = error;
      log.error("image-gen", `${model} failed; trying the next model`, error);
    }
  }
  throw lastError;
}

async function requestImage(
  model: string,
  size: string,
  prompt: string,
): Promise<Buffer> {
  const res = await fetch(`${AI_GATEWAY_URL}/v1/images/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await aiGatewayCredential()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, prompt: prompt + NO_TEXT, n: 1, size }),
  });
  if (!res.ok) {
    throw new Error(
      `AI Gateway image generation failed: ${res.status} ${await res.text()}`,
    );
  }
  const body = (await res.json()) as { data?: { b64_json?: string }[] };
  const b64 = body.data?.[0]?.b64_json;
  if (!b64) throw new Error("AI Gateway returned no image data");
  return Buffer.from(b64, "base64");
}

async function storeImage(bytes: Buffer, name: string): Promise<string> {
  // Store with the real format (Flux returns JPEG, Recraft PNG); a wrong
  // label breaks anything that trusts it, like the AI player's vision call.
  const type = detectImageType(bytes) ?? { mediaType: "image/png", ext: "png" };
  const blob = await put(`prompts/${name}.${type.ext}`, bytes, {
    access: "public",
    contentType: type.mediaType,
    addRandomSuffix: true,
  });
  return blob.url;
}
