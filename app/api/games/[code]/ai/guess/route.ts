import { after } from "next/server";
import { z } from "zod";
import { withGameContext } from "@/lib/api/with-game-context";
import { jsonResponse } from "@/lib/api/json";
import { parseBody } from "@/lib/api/zod";
import { playAiGuessTurn } from "@/lib/ai-turns";

const AiGuessRequestSchema = z.object({
  promptId: z.string().uuid(),
  promptIndex: z.number().int().min(0),
  category: z.string().optional(),
});

// Leave room for the AI to space its guesses across a long guessing window.
export const maxDuration = 300;

/**
 * The host's client calls this when an image's guessing phase starts. The AI
 * player looks at the image and submits its guesses in the background
 * (lib/ai-turns.ts); this responds right away.
 */
export const POST = withGameContext(
  { requireHost: true, requireRound: true },
  async (request, { code, round }) => {
    const parsed = await parseBody(request, AiGuessRequestSchema);
    if (!parsed.ok) return parsed.response;
    const { promptId, promptIndex, category } = parsed.data;

    after(() =>
      playAiGuessTurn({
        code,
        roundId: round!.id,
        promptId,
        promptIndex,
        category: category ?? "",
      }),
    );
    return jsonResponse({ accepted: true }, 202);
  },
);
