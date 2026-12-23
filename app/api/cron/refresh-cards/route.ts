import { NextResponse } from "next/server";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { checkCronAuth } from "@/lib/cron-auth";
import { planRefresh } from "@/lib/refresh-cards";
import { refreshCards } from "@/workflows/refresh-cards";

/**
 * Called daily by the refresh-cards schedule. Starts the refresh workflow
 * (workflows/refresh-cards.ts) and returns right away; the run's steps and
 * result show up under Workflows in the Vercel dashboard.
 *
 * `?dryRun=1` reports the plan without writing or calling Claude.
 */
export async function GET(request: Request) {
  const denied = checkCronAuth(request);
  if (denied) return denied;

  if (new URL(request.url).searchParams.get("dryRun") === "1") {
    const { summary } = await planRefresh(Date.now(), true);
    return NextResponse.json(summary);
  }

  // A schedule run can be delivered more than once; keyed on its execution
  // ID, a redelivery finds the existing run instead of starting another.
  const executionId = request.headers.get("ce-id");
  try {
    const run = await start(
      refreshCards,
      [new Date().toISOString()],
      executionId
        ? {
            hook: {
              token: `refresh-cards:${executionId}`,
              minRetention: "1 day",
            },
          }
        : undefined,
    );
    return NextResponse.json({ runId: run.runId });
  } catch (error) {
    if (HookConflictError.is(error)) {
      return NextResponse.json({
        runId: error.conflictingRunId,
        duplicate: true,
      });
    }
    throw error;
  }
}
