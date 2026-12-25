import { after } from "next/server";
import { db } from "@/lib/db";
import { games, rounds, prompts, users } from "@/lib/db/schema";
import { eq, max, inArray } from "drizzle-orm";
import { getDealHistory, getPlayableCards } from "@/lib/db/word-cards";
import { dealCards } from "@/lib/deal-cards";
import { EXCLUDED_CATEGORIES } from "@/lib/card-rotation";
import { withGameContext } from "@/lib/api/with-game-context";
import { errorResponse, jsonResponse } from "@/lib/api/json";
import { parseBody } from "@/lib/api/zod";
import { StartRequestSchema } from "@/lib/api/types";
import { getAiUserId } from "@/lib/ai-player";
import { isAiPlayerAvailable } from "@/lib/ai-availability";
import { playAiPromptTurn } from "@/lib/ai-turns";
import { setRoomStorage } from "@/lib/liveblocks-server";

export const POST = withGameContext(
  { requireHost: true },
  async (request, { game, code }) => {
    const parsed = await parseBody(request, StartRequestSchema);
    if (!parsed.ok) return parsed.response;
    const { category, includeAi } = parsed.data;

    // The AI player (when enabled) plays alongside the humans as a regular
    // player, so one person plus the AI is enough to start. Out of AI
    // Gateway credit, it sits out: the round goes ahead without it if there
    // are still two humans.
    const aiAvailable = includeAi && (await isAiPlayerAvailable());
    if (includeAi && !aiAvailable) {
      await setRoomStorage(code, { aiPlayer: false });
      if (parsed.data.playerUserIds.length < 2) {
        return errorResponse(
          "Lulu is out of credits right now. Remove Lulu or invite a friend.",
          409,
        );
      }
    }
    const aiUserId = aiAvailable ? await getAiUserId() : null;
    const playerUserIds = aiUserId
      ? [...parsed.data.playerUserIds.filter((id) => id !== aiUserId), aiUserId]
      : parsed.data.playerUserIds;

    const playerUsers = await db
      .select()
      .from(users)
      .where(inArray(users.id, playerUserIds));

    if (playerUsers.length < 2)
      return errorResponse("Not enough registered players", 400);

    // Preserve order from the request — single Map lookup beats find() per id.
    const byId = new Map(playerUsers.map((u) => [u.id, u]));
    const orderedPlayers = playerUserIds
      .map((id) => byId.get(id))
      .filter((u): u is (typeof playerUsers)[number] => Boolean(u));

    const [maxRow] = await db
      .select({ maxRound: max(rounds.roundNumber) })
      .from(rounds)
      .where(eq(rounds.gameId, game.id));

    const nextRoundNumber = (maxRow?.maxRound ?? 0) + 1;

    // Don't deal a card this game has already played in an earlier round.
    const playedRows = await db
      .selectDistinct({ targetWord: prompts.targetWord })
      .from(prompts)
      .innerJoin(rounds, eq(prompts.roundId, rounds.id))
      .where(eq(rounds.gameId, game.id));

    // Never deal someone a card they've had before, in any game, until
    // they've been through the whole deck.
    const [deck, historyByPlayer] = await Promise.all([
      getPlayableCards(),
      getDealHistory(orderedPlayers.map((p) => p.id)),
    ]);
    const dealt = dealCards({
      playerIds: orderedPlayers.map((p) => p.id),
      cards: deck,
      category,
      historyByPlayer,
      playedInGame: new Set(
        playedRows.map((r) => r.targetWord.trim().toLowerCase()),
      ),
      excludedCategories: EXCLUDED_CATEGORIES,
    });
    if (!dealt) {
      return errorResponse("Not enough word cards available", 500);
    }

    // Round + prompts must commit atomically. Without this, a failed prompts
    // insert would leave an orphan round visible to the rest of the game.
    const { round, promptEntries } = await db.transaction(async (tx) => {
      const [insertedRound] = await tx
        .insert(rounds)
        .values({
          gameId: game.id,
          roundNumber: nextRoundNumber,
          status: "prompting",
        })
        .returning();
      if (!insertedRound) throw new Error("Failed to create round");

      const promptEntries = await tx
        .insert(prompts)
        .values(
          orderedPlayers.map((player) => {
            const card = dealt.get(player.id)!;
            return {
              roundId: insertedRound.id,
              userId: player.id,
              targetWord: card.objective,
              tabooWords: card.taboos,
            };
          }),
        )
        .returning();

      await tx
        .update(games)
        .set({ status: "active", currentRoundId: insertedRound.id })
        .where(eq(games.id, game.id));

      return { round: insertedRound, promptEntries };
    });

    const assignments: Record<
      string,
      { promptId: string; targetWord: string; tabooWords: string[] }
    > = {};
    for (const p of promptEntries) {
      assignments[p.userId] = {
        promptId: p.id,
        targetWord: p.targetWord,
        tabooWords: p.tabooWords,
      };
    }

    if (aiUserId) {
      // Reset before responding so clients never see last round's flag;
      // the AI's prompt arrives in the background and flips it back.
      await setRoomStorage(code, { aiUserId, aiSubmitted: false });
      after(() =>
        playAiPromptTurn({ code, roundId: round.id, category: category ?? "" }),
      );
    }

    return jsonResponse({
      roundId: round.id,
      roundNumber: nextRoundNumber,
      assignments,
    });
  },
);
