import { withGameContext } from "@/lib/api/with-game-context";
import { jsonResponse } from "@/lib/api/json";
import { isAiPlayerAvailable } from "@/lib/ai-availability";

export const GET = withGameContext({}, async (_request, { game }) => {
  return jsonResponse({
    hostUserId: game.hostId,
    // False when AI Gateway credit is too low for the AI player.
    aiAvailable: await isAiPlayerAvailable(),
  });
});
