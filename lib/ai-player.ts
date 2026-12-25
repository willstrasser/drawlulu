// "Lulu", the optional AI competitor. It plays by the same rules as
// everyone: writes a prompt for its card under the taboo check, and guesses
// other players' images through the normal scoring path.
import Anthropic from "@anthropic-ai/sdk";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { AI_GATEWAY_URL, aiGatewayCredential } from "@/lib/ai-gateway";
import { detectImageType } from "@/lib/image-type";

import { AI_MAX_GUESSES, AI_PLAYER_NAME } from "@/lib/ai-constants";

export { AI_MAX_GUESSES, AI_PLAYER_NAME };

const MODEL = "anthropic/claude-haiku-5.5";
const mock = () => process.env.MOCK_AI === "true";

/** The AI player's user row (created on first use). */
export async function getAiUserId(): Promise<string> {
  const where = and(eq(users.oauthProvider, "bot"), eq(users.oauthId, "lulu"));
  const [existing] = await db.select({ id: users.id }).from(users).where(where);
  if (existing) return existing.id;
  await db
    .insert(users)
    .values({ username: AI_PLAYER_NAME, oauthProvider: "bot", oauthId: "lulu" })
    .onConflictDoNothing();
  const [created] = await db.select({ id: users.id }).from(users).where(where);
  if (!created) throw new Error("Could not create the AI player");
  return created.id;
}

async function claude(): Promise<Anthropic> {
  return new Anthropic({
    apiKey: await aiGatewayCredential(),
    baseURL: AI_GATEWAY_URL,
  });
}

function text(message: Anthropic.Message): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

/** Writes the AI's image prompt for its card, like a player would. */
export async function writeAiPrompt({
  targetWord,
  tabooWords,
  category,
}: {
  targetWord: string;
  tabooWords: string[];
  category: string;
}): Promise<string> {
  if (mock()) return "A mysterious object on a table, drawn badly";
  const message = await (
    await claude()
  ).messages.create({
    model: MODEL,
    max_tokens: 1000,
    output_config: {
      effort: "low",
      // A JSON field holds only the final prompt; plain text replies have
      // included drafts and self-corrections ("Wait, ... Corrected:").
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: { prompt: { type: "string" } },
          required: ["prompt"],
          additionalProperties: false,
        },
      },
    },
    messages: [
      {
        role: "user",
        content: `You're playing Drawlulu, a party game. Write a short prompt (8–20 words) for an AI image generator so the other players can guess the target from the picture. Be clever and a little playful, like a human player.

Target: ${targetWord}
Category: ${category || "anything"}
Never use these taboo words, or the target itself: ${tabooWords.join(", ")}
Don't describe logos or trademarks; image models refuse to draw them.`,
      },
    ],
  });
  return parsePromptReply(text(message));
}

/** Reads the prompt from a structured reply; falls back to the first line. */
export function parsePromptReply(reply: string): string {
  try {
    const parsed: unknown = JSON.parse(reply);
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as { prompt?: unknown }).prompt === "string"
    ) {
      return (parsed as { prompt: string }).prompt.trim();
    }
  } catch {
    // Not JSON; fall through.
  }
  return (reply.split("\n").find((line) => line.trim()) ?? "")
    .trim()
    .replace(/^["']|["']$/g, "");
}

/** Looks at an image and returns up to AI_MAX_GUESSES guesses, best first. */
export async function pickAiGuesses({
  imageUrl,
  category,
  mockTarget,
}: {
  imageUrl: string;
  category: string;
  /** MOCK_AI only: the right answer, so tests can exercise a correct guess. */
  mockTarget?: string;
}): Promise<string[]> {
  if (mock()) return ["definitely not it", mockTarget ?? "unknown"];

  const res = await fetch(imageUrl);
  if (!res.ok) throw new Error(`Couldn't load image: ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  // Use the real format: stored labels have been wrong (JPEG saved as PNG),
  // and Claude rejects a media type that doesn't match the bytes.
  const type = detectImageType(bytes);
  if (!type) throw new Error("Unrecognized image format");
  const mediaType = type.mediaType;
  const data = bytes.toString("base64");

  const message = await (
    await claude()
  ).messages.create({
    model: MODEL,
    max_tokens: 1000,
    output_config: { effort: "low" },
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: mediaType, data },
          },
          {
            type: "text",
            text: `You're playing Drawlulu: another player wrote a prompt for an AI image generator to hint at a secret target, and this image is the result. The target is a word or short phrase from the category "${category || "anything"}" (a person, title, place, thing or concept). Images can be weird or misleading.

Reply with only a JSON array of your ${AI_MAX_GUESSES} best guesses, most likely first, e.g. ["Pizza","Bagel","Frisbee"].`,
          },
        ],
      },
    ],
  });
  return parseGuesses(text(message));
}

/** Pulls guesses out of a model reply; tolerant of stray text around the JSON. */
export function parseGuesses(reply: string): string[] {
  const start = reply.indexOf("[");
  const end = reply.lastIndexOf("]");
  if (start === -1 || end <= start) return [];
  try {
    const parsed: unknown = JSON.parse(reply.slice(start, end + 1));
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    return parsed
      .filter((g): g is string => typeof g === "string")
      .map((g) => g.trim())
      .filter(
        (g) => g && !seen.has(g.toLowerCase()) && seen.add(g.toLowerCase()),
      )
      .slice(0, AI_MAX_GUESSES);
  } catch {
    return [];
  }
}

/**
 * When to submit each guess, as ms from now, spread across the time left so
 * humans get a head start: roughly 30%, 55% and 80% of the window, never
 * closer than 1.5s to the end.
 */
export function guessDelaysMs(windowMs: number, count: number): number[] {
  const fractions = [0.3, 0.55, 0.8];
  const latest = Math.max(0, windowMs - 1500);
  return fractions
    .slice(0, count)
    .map((f) => Math.min(Math.round(windowMs * f), latest));
}
