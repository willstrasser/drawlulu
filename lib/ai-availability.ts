import { AI_GATEWAY_URL, aiGatewayCredential } from "@/lib/ai-gateway";
import { log } from "@/lib/logger";

/**
 * The AI player is only offered while AI Gateway has at least this much
 * credit (USD). Lulu itself costs well under a cent a round; the reserve
 * keeps credit for the game's image generation, which bills the same
 * balance.
 */
export const AI_MIN_CREDITS_USD = 1;

const OK_TTL_MS = 60_000;
const ERROR_TTL_MS = 15_000;
let cached: { available: boolean; until: number } | undefined;

/**
 * Whether the AI player can play right now, based on the AI Gateway credit
 * balance. Cached briefly per instance; a failed balance check counts as
 * unavailable, so the AI never spends credit we can't confirm.
 */
export async function isAiPlayerAvailable(): Promise<boolean> {
  if (process.env.MOCK_AI === "true") return true;
  if (cached && cached.until > Date.now()) return cached.available;

  try {
    const res = await fetch(`${AI_GATEWAY_URL}/v1/credits`, {
      headers: { Authorization: `Bearer ${await aiGatewayCredential()}` },
    });
    if (!res.ok) throw new Error(`GET /v1/credits → ${res.status}`);
    const { balance } = (await res.json()) as { balance?: string };
    const available = Number(balance) >= AI_MIN_CREDITS_USD;
    cached = { available, until: Date.now() + OK_TTL_MS };
  } catch (error) {
    log.error("ai-player", "Credit balance check failed", error);
    cached = { available: false, until: Date.now() + ERROR_TTL_MS };
  }
  return cached.available;
}
