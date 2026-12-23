import { getVercelOidcToken } from "@vercel/oidc";

export const AI_GATEWAY_URL = "https://ai-gateway.vercel.sh";

/**
 * Credential for Vercel AI Gateway: AI_GATEWAY_API_KEY when set, else the
 * project's OIDC token (automatic on Vercel; `vercel env pull` locally, valid
 * 12h). Call per request so long-running work picks up a refreshed token.
 */
export async function aiGatewayCredential(): Promise<string> {
  return process.env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
}
