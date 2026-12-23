import { Liveblocks } from "@liveblocks/node";
import type { GuessEntry, Storage } from "@/liveblocks.config";

let client: Liveblocks | undefined;

function liveblocks(): Liveblocks {
  client ??= new Liveblocks({ secret: process.env.LIVEBLOCKS_SECRET_KEY! });
  return client;
}

export const roomIdFor = (code: string) => `game-${code}`;

/** Current room storage as plain JSON (fields may be missing in old rooms). */
export async function readRoomStorage(code: string): Promise<Partial<Storage>> {
  return (await liveblocks().getStorageDocument(
    roomIdFor(code),
    "json",
  )) as Partial<Storage>;
}

/** Sets top-level storage fields from the server; clients see it live. */
export async function setRoomStorage(
  code: string,
  fields: Partial<Storage>,
): Promise<void> {
  await liveblocks().mutateStorage(roomIdFor(code), ({ root }) => {
    for (const [key, value] of Object.entries(fields)) {
      root.set(key, value as never);
    }
  });
}

/** Appends a guess to the live guess feed, like a player's client does. */
export async function appendRoomGuess(
  code: string,
  guess: GuessEntry,
): Promise<void> {
  await liveblocks().mutateStorage(roomIdFor(code), ({ root }) => {
    const current =
      (root.get("currentGuesses") as GuessEntry[] | undefined) ?? [];
    root.set("currentGuesses", [...current, guess] as never);
  });
}
