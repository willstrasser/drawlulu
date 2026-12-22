// Database side of the daily deck refresh. The schedule route calls
// planRefresh directly for ?dryRun=1; the refresh-cards workflow runs both
// functions as durable steps.
import { and, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { prompts, rounds, wordCards } from "@/lib/db/schema";
import { isPlayable } from "@/lib/db/word-cards";
import {
  ROTATION,
  countByCategory,
  normalizeObjective,
  pickCardsToSilence,
  planRefill,
  splitRefill,
  type RefillBatch,
} from "@/lib/card-rotation";
import type { WordCard } from "@/lib/cards";

const DAY_MS = 24 * 60 * 60 * 1000;

export type RefreshPlan = {
  summary: {
    dryRun: boolean;
    silenced: string[];
    silencedUntil: Date;
    playableByCategory: Record<string, number>;
    recentRounds: number;
    refill: { total: number; deficits: Record<string, number> };
  };
  /** Parallel generation batches; empty when there's nothing to generate. */
  batches: RefillBatch[];
  /** Every category currently in the deck. */
  categories: string[];
  /** Objectives already in the deck (any state). */
  existingObjectives: string[];
};

/**
 * 1. Silence cards played in the last couple of weeks (they come back on
 *    their own when silenced_until passes). Skipped when `dryRun`.
 * 2. Plan which categories to refill. When nobody has played recently and
 *    nothing is short, there are no batches (and no Claude cost).
 *
 * Safe to retry: re-silencing the same cards just moves silenced_until.
 */
export async function planRefresh(
  now: number,
  dryRun: boolean,
): Promise<RefreshPlan> {
  const since = new Date(now - ROTATION.lookbackDays * DAY_MS);

  const usage = await db
    .select({
      id: wordCards.id,
      category: wordCards.category,
      objective: wordCards.objective,
      uses: sql<number>`count(${prompts.id})::int`,
      lastUsedAt: sql<Date | null>`max(${prompts.createdAt})`,
    })
    .from(wordCards)
    .leftJoin(
      prompts,
      and(
        sql`lower(${prompts.targetWord}) = lower(${wordCards.objective})`,
        gt(prompts.createdAt, since),
      ),
    )
    .where(isPlayable())
    .groupBy(wordCards.id);

  const toSilence = pickCardsToSilence(
    usage.map((u) => ({
      ...u,
      lastUsedAt: u.lastUsedAt ? new Date(u.lastUsedAt) : null,
    })),
  );
  const silencedUntil = new Date(now + ROTATION.silenceDays * DAY_MS);

  if (!dryRun && toSilence.length > 0) {
    await db
      .update(wordCards)
      .set({ silencedUntil })
      .where(inArray(wordCards.id, toSilence));
  }

  const silencedSet = new Set(toSilence);
  const stillPlayable = usage.filter((u) => !silencedSet.has(u.id));
  const playableByCategory = countByCategory(stillPlayable);

  const [activity] = await db
    .select({ recentRounds: sql<number>`count(*)::int` })
    .from(rounds)
    .where(
      gt(
        rounds.createdAt,
        new Date(now - ROTATION.activityLookbackDays * DAY_MS),
      ),
    );
  const recentRounds = activity?.recentRounds ?? 0;
  const plan = planRefill(playableByCategory, recentRounds > 0);

  const allObjectives = await db
    .select({ objective: wordCards.objective })
    .from(wordCards);

  return {
    summary: {
      dryRun,
      silenced: usage
        .filter((u) => silencedSet.has(u.id))
        .map((u) => `${u.category}: ${u.objective}`),
      silencedUntil,
      playableByCategory: Object.fromEntries(playableByCategory),
      recentRounds,
      refill: {
        total: plan.total,
        deficits: Object.fromEntries(plan.deficits),
      },
    },
    batches: splitRefill(plan),
    categories: [...playableByCategory.keys()],
    existingObjectives: allObjectives.map((r) => r.objective),
  };
}

/**
 * Inserts generated cards that aren't already in the deck. Re-reads the deck
 * first, so a retry after a committed insert doesn't add duplicates.
 */
export async function insertFreshCards(
  generated: WordCard[],
): Promise<{ inserted: string[]; duplicatesSkipped: number }> {
  const existing = await db
    .select({ objective: wordCards.objective })
    .from(wordCards);
  const seen = new Set(existing.map((r) => normalizeObjective(r.objective)));
  const fresh = generated.filter((card) => {
    const key = normalizeObjective(card.objective);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (fresh.length > 0) {
    await db.insert(wordCards).values(
      fresh.map((card) => ({
        objective: card.objective.trim(),
        category: card.category.trim(),
        taboos: card.taboos,
        source: "ai_generated" as const,
      })),
    );
  }

  return {
    inserted: fresh.map((c) => `${c.category}: ${c.objective}`),
    duplicatesSkipped: generated.length - fresh.length,
  };
}
