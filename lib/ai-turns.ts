// Background turns for the AI player, run with after() once a route has
// responded. Results reach players through the database and Liveblocks
// storage, exactly like a human player's actions.
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { guesses, prompts } from "@/lib/db/schema";
import {
  AI_PLAYER_NAME,
  getAiUserId,
  guessDelaysMs,
  pickAiGuesses,
  writeAiPrompt,
} from "@/lib/ai-player";
import { recordGuess } from "@/lib/guesses";
import {
  appendRoomGuess,
  readRoomStorage,
  setRoomStorage,
} from "@/lib/liveblocks-server";
import { validateTabooWords } from "@/lib/utils";
import { isAiPlayerAvailable } from "@/lib/ai-availability";
import { PHASE } from "@/lib/phases";
import { log } from "@/lib/logger";

/** Writes and submits the AI's prompt for this round. */
export async function playAiPromptTurn({
  code,
  roundId,
  category,
}: {
  code: string;
  roundId: string;
  category: string;
}): Promise<void> {
  const aiUserId = await getAiUserId();
  try {
    const [prompt] = await db
      .select()
      .from(prompts)
      .where(and(eq(prompts.roundId, roundId), eq(prompts.userId, aiUserId)));
    if (!prompt) return;

    const promptText = await writeAiPrompt({
      targetWord: prompt.targetWord,
      tabooWords: prompt.tabooWords,
      category,
    });
    const { sanitizedPrompt, forbiddenWordsUsed } = validateTabooWords(
      promptText,
      prompt.tabooWords,
    );
    await db
      .update(prompts)
      .set({ originalPrompt: promptText, sanitizedPrompt, forbiddenWordsUsed })
      .where(eq(prompts.id, prompt.id));
  } catch (error) {
    // No prompt means the AI gets trolled at generation, like any player.
    log.error("ai-player", "Prompt turn failed", error);
  } finally {
    // Either way, don't hold the round up waiting for the AI.
    await setRoomStorage(code, { aiSubmitted: true });
  }
}

/**
 * Guesses one image: picks up to three answers, then submits them spaced
 * across the guessing window, stopping once one is right or the game moves
 * on. Skips images the AI already guessed (e.g. a repeated trigger).
 */
export async function playAiGuessTurn({
  code,
  roundId,
  promptId,
  promptIndex,
  category,
}: {
  code: string;
  roundId: string;
  promptId: string;
  promptIndex: number;
  category: string;
}): Promise<void> {
  try {
    // Credit can run out mid-game; then the AI just stops guessing.
    if (!(await isAiPlayerAvailable())) return;
    const aiUserId = await getAiUserId();
    const [prompt] = await db
      .select()
      .from(prompts)
      .where(eq(prompts.id, promptId));
    if (!prompt || prompt.roundId !== roundId || prompt.userId === aiUserId)
      return;
    if (!prompt.imageUrl) return;
    const already = await db
      .select({ id: guesses.id })
      .from(guesses)
      .where(and(eq(guesses.promptId, promptId), eq(guesses.userId, aiUserId)));
    if (already.length > 0) return;

    const storage = await readRoomStorage(code);
    const windowMs = (storage.timerEndsAt ?? Date.now() + 30_000) - Date.now();
    const started = Date.now();

    const candidates = await pickAiGuesses({
      imageUrl: prompt.imageUrl,
      category,
      mockTarget: prompt.targetWord,
    });
    const delays = guessDelaysMs(windowMs, candidates.length);

    for (const [i, guessText] of candidates.entries()) {
      const wait = started + delays[i]! - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));

      const now = await readRoomStorage(code);
      if (
        now.gamePhase !== PHASE.GUESSING ||
        now.currentPromptIndex !== promptIndex
      )
        return;

      const result = await recordGuess({
        promptId,
        roundId,
        userId: aiUserId,
        guessText,
      });
      if (!result.ok) return;
      await appendRoomGuess(code, {
        userId: aiUserId,
        username: AI_PLAYER_NAME,
        guessText,
        isCorrect: result.isCorrect,
        pointsAwarded: result.pointsAwarded,
        timestamp: Date.now(),
      });
      if (result.isCorrect) return;
    }
  } catch (error) {
    log.error("ai-player", "Guess turn failed", error, { promptId });
  }
}
