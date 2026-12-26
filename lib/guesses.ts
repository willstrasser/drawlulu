import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { guesses, prompts } from "@/lib/db/schema";
import { getGuesserScore } from "@/lib/scoring";
import { isCorrectGuess } from "@/lib/guess-match";

type RecordGuessResult =
  | { ok: true; isCorrect: boolean; pointsAwarded: number }
  | { ok: false; status: number; error: string };

/**
 * Records a guess on a prompt and scores it by rank among correct guesses.
 * Shared by player guesses and the AI player so both score identically.
 */
export async function recordGuess({
  promptId,
  roundId,
  userId,
  guessText,
}: {
  promptId: string;
  roundId: string;
  userId: string;
  guessText: string;
}): Promise<RecordGuessResult> {
  // Pre-flight checks before the transaction (cheap rejects).
  const [prompt] = await db
    .select()
    .from(prompts)
    .where(eq(prompts.id, promptId));

  if (!prompt) return { ok: false, status: 404, error: "Prompt not found" };
  if (prompt.roundId !== roundId)
    return { ok: false, status: 403, error: "Forbidden" };
  if (prompt.userId === userId)
    return { ok: false, status: 400, error: "Can't guess your own prompt" };

  const existingCorrect = await db
    .select()
    .from(guesses)
    .where(
      and(
        eq(guesses.promptId, promptId),
        eq(guesses.userId, userId),
        eq(guesses.isCorrect, true),
      ),
    );

  if (existingCorrect.length > 0)
    return { ok: false, status: 400, error: "Already guessed correctly" };

  const isCorrect = isCorrectGuess(guessText, prompt.targetWord);

  if (!isCorrect) {
    const [inserted] = await db
      .insert(guesses)
      .values({
        promptId,
        userId,
        guessText: guessText.trim(),
        isCorrect: false,
        pointsAwarded: 0,
      })
      .returning();
    if (!inserted) throw new Error("Insert returned no row");
    return { ok: true, isCorrect: false, pointsAwarded: 0 };
  }

  const inserted = await db.transaction(async (tx) => {
    // Lock the prompt row, then re-read to defend against TOCTOU
    // (e.g. prompt deleted/changed between pre-flight and tx start).
    const [lockedPrompt] = await tx
      .select()
      .from(prompts)
      .where(eq(prompts.id, promptId))
      .for("update");

    if (!lockedPrompt) throw new Error("Prompt vanished during guess");

    const allCorrect = await tx
      .select()
      .from(guesses)
      .where(and(eq(guesses.promptId, promptId), eq(guesses.isCorrect, true)));

    const [row] = await tx
      .insert(guesses)
      .values({
        promptId,
        userId,
        guessText: guessText.trim(),
        isCorrect: true,
        pointsAwarded: getGuesserScore(allCorrect.length),
      })
      .returning();

    if (!row) throw new Error("Insert returned no row");
    return row;
  });
  return { ok: true, isCorrect: true, pointsAwarded: inserted.pointsAwarded };
}
