import { db } from "@/lib/db";
import { prompts, wordCards } from "@/lib/db/schema";
import {
  and,
  count,
  eq,
  inArray,
  isNull,
  lte,
  max,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { DealableCard } from "@/lib/deal-cards";
import type { CategorySummary } from "@/lib/api/types";

/** Active and not temporarily silenced by the refresh-cards cron. */
export function isPlayable(): SQL {
  return and(
    eq(wordCards.isActive, true),
    or(
      isNull(wordCards.silencedUntil),
      lte(wordCards.silencedUntil, sql`now()`),
    ),
  )!;
}

/** Every playable card, for dealing a round (the deck is a few hundred). */
export async function getPlayableCards(): Promise<DealableCard[]> {
  const rows = await db
    .select({
      objective: wordCards.objective,
      category: wordCards.category,
      taboos: wordCards.taboos,
    })
    .from(wordCards)
    .where(isPlayable());
  return rows.map((r) => ({ ...r, taboos: r.taboos.map((t) => t.word) }));
}

/**
 * Per player, every card they've been dealt (in any game) and when they last
 * got it, keyed by lowercased objective.
 */
export async function getDealHistory(
  userIds: string[],
): Promise<Map<string, Map<string, number>>> {
  const byPlayer = new Map<string, Map<string, number>>();
  if (userIds.length === 0) return byPlayer;
  const rows = await db
    .select({
      userId: prompts.userId,
      objective: sql<string>`lower(${prompts.targetWord})`,
      lastDealt: max(prompts.createdAt),
    })
    .from(prompts)
    .where(inArray(prompts.userId, userIds))
    .groupBy(prompts.userId, sql`lower(${prompts.targetWord})`);
  for (const { userId, objective, lastDealt } of rows) {
    if (!byPlayer.has(userId)) byPlayer.set(userId, new Map());
    byPlayer.get(userId)!.set(objective, lastDealt?.getTime() ?? 0);
  }
  return byPlayer;
}

export async function getActiveCategories(): Promise<CategorySummary[]> {
  return db
    .select({ name: wordCards.category, cardCount: count() })
    .from(wordCards)
    .where(isPlayable())
    .groupBy(wordCards.category)
    .orderBy(wordCards.category);
}
