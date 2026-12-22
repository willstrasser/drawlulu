import { FatalError } from "workflow";
import type { RefillBatch } from "@/lib/card-rotation";
import type { WordCard } from "@/lib/cards";
import { generateCards } from "@/lib/generate-cards";
import { insertFreshCards, planRefresh } from "@/lib/refresh-cards";
import { log } from "@/lib/logger";

/**
 * Daily deck refresh, started by the refresh-cards schedule. Each step is its
 * own function invocation with its own duration limit and retries, so slow
 * Claude batches can't push the whole job past one function's ceiling, and a
 * failed batch retries without redoing the others.
 */
export async function refreshCards(startedAt: string) {
  "use workflow";

  const plan = await planStep(startedAt);
  if (plan.batches.length === 0) {
    return { ...plan.summary, inserted: [], skipped: "idle" as const };
  }

  // Keep whatever succeeds: one failed batch shouldn't discard the others.
  const results = await Promise.allSettled(
    plan.batches.map((batch) =>
      generateStep(batch, plan.categories, plan.existingObjectives, startedAt),
    ),
  );
  const generated = results.flatMap((r) =>
    r.status === "fulfilled" ? r.value : [],
  );
  const failedBatches = results.filter((r) => r.status === "rejected").length;
  if (failedBatches === results.length) {
    // Silencing already committed; it's still worth keeping on its own.
    throw new FatalError("Card generation failed in every batch");
  }

  const result = await insertStep(generated, failedBatches);
  return {
    ...plan.summary,
    batches: results.length,
    failedBatches,
    ...result,
  };
}

async function planStep(startedAt: string) {
  "use step";
  return planRefresh(Date.parse(startedAt), false);
}

// Claude with web search takes a few minutes; leave headroom under the
// step's function duration limit (300s).
const BATCH_BUDGET_MS = 270_000;

async function generateStep(
  batch: RefillBatch,
  categories: string[],
  existingObjectives: string[],
  startedAt: string,
): Promise<WordCard[]> {
  "use step";
  try {
    return await generateCards({
      ...batch,
      categories,
      existingObjectives,
      deadline: Date.now() + BATCH_BUDGET_MS,
      today: new Date(startedAt),
    });
  } catch (error) {
    log.error("cron/refresh-cards", "Card generation batch failed", error);
    throw error;
  }
}
// One retry covers a transient API error; more would mostly repeat
// expensive web searches.
generateStep.maxRetries = 1;

async function insertStep(generated: WordCard[], failedBatches: number) {
  "use step";
  const result = await insertFreshCards(generated);
  log.info("cron/refresh-cards", "Deck refreshed", {
    failedBatches,
    inserted: result.inserted.length,
    duplicatesSkipped: result.duplicatesSkipped,
  });
  return result;
}
