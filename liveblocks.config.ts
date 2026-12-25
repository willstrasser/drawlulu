import { createClient } from "@liveblocks/client";
import { createRoomContext } from "@liveblocks/react";

const client = createClient({
  authEndpoint: "/api/liveblocks-auth",
});

export type Presence = {
  username: string;
  imageUrl?: string;
  isReady: boolean;
  // the following values will change over the course of the gameplay
  hasSubmittedPrompt: boolean;
};

import type { GamePhase } from "@/lib/phases";
export { PHASE } from "@/lib/phases";
export type { GamePhase } from "@/lib/phases";

export type GuessEntry = {
  userId: string;
  username: string;
  guessText: string;
  isCorrect: boolean;
  pointsAwarded: number;
  timestamp: number;
};

export type Storage = {
  gamePhase: GamePhase;
  currentPromptIndex: number;
  timerEndsAt: number | null;
  currentGuesses: GuessEntry[];
  selectedCategory: string;
  // Time limits the host picked in the lobby, in seconds.
  promptSeconds: number;
  guessSeconds: number;
  roundNumber: number;
  newGameCode: string;
  // Wall-clock ms when background music started for the room (null = paused).
  // All players seek to (now - musicStartedAt) % duration so the track stays
  // in sync across clients.
  musicStartedAt: number | null;
  // Optional AI competitor ("Lulu"). The host toggles aiPlayer in the lobby;
  // the server sets aiUserId when a round starts and aiSubmitted once the AI
  // has written its prompt. Missing in rooms created before the AI existed.
  aiPlayer?: boolean;
  aiUserId?: string;
  aiSubmitted?: boolean;
};

export type UserMeta = {
  id: string; // User UUID from our DB, set by liveblocks.prepareSession(userId)
  info: {
    username: string;
    imageUrl?: string;
  };
};

export const {
  RoomProvider,
  useRoom,
  useMyPresence,
  useOthers,
  useSelf,
  useStorage,
  useMutation,
  useBroadcastEvent,
  useEventListener,
} = createRoomContext<Presence, Storage, UserMeta>(client);
