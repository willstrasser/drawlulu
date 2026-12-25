import { recordGuess } from "@/lib/guesses";
import { withGameContext } from "@/lib/api/with-game-context";
import { errorResponse, jsonResponse } from "@/lib/api/json";
import { parseBody } from "@/lib/api/zod";
import { GuessRequestSchema } from "@/lib/api/types";

export const POST = withGameContext(
  { requireRound: true, requirePlayer: true },
  async (request, { user, round }) => {
    const parsed = await parseBody(request, GuessRequestSchema);
    if (!parsed.ok) return parsed.response;
    const { promptId, guessText } = parsed.data;

    const result = await recordGuess({
      promptId,
      roundId: round!.id,
      userId: user.userId,
      guessText,
    });
    if (!result.ok) return errorResponse(result.error, result.status);

    return jsonResponse({
      isCorrect: result.isCorrect,
      pointsAwarded: result.pointsAwarded,
      username: user.username,
    });
  },
);
