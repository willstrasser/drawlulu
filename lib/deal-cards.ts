// Pure card-dealing logic for starting a round. DB access lives in the start
// route; everything here is deterministic given `random`, so it can be tested.

export type DealableCard = {
  objective: string;
  category: string;
  taboos: string[];
};

export type DealInput = {
  playerIds: string[];
  /** Every playable card in the deck. */
  cards: DealableCard[];
  /** The host's category; other categories are fallbacks. Without one,
   *  every category is equally preferred. */
  category?: string | undefined;
  /** Per player: lowercased objective → when they were last dealt it (ms). */
  historyByPlayer: Map<string, Map<string, number>>;
  /** Lowercased objectives already dealt in this game. */
  playedInGame: Set<string>;
  /** Categories that are only dealt when explicitly chosen. */
  excludedCategories?: Set<string>;
  random?: () => number;
};

const key = (objective: string) => objective.trim().toLowerCase();

/**
 * Deals each player a distinct card, never one they've been dealt before
 * unless the whole deck is used up for them. Preference per player:
 *
 * 1. chosen category, new to them, not yet played this game
 * 2. any category, new to them, not yet played this game
 * 3. one they've had before — the one they saw longest ago
 * 4. last resort: a card already played this game (starting the round beats
 *    failing to)
 *
 * Players with the fewest fresh options pick first, so one player doesn't
 * take the only card another hasn't seen. Returns null when there are fewer
 * cards than players.
 */
export function dealCards({
  playerIds,
  cards,
  category,
  historyByPlayer,
  playedInGame,
  excludedCategories = new Set(),
  random = Math.random,
}: DealInput): Map<string, DealableCard> | null {
  const pool = shuffle(
    cards.filter(
      (c) => c.category === category || !excludedCategories.has(c.category),
    ),
    random,
  );
  if (pool.length < playerIds.length) return null;

  // Lower rank is better; within a rank, earlier in the shuffled pool wins,
  // except repeats, which prefer the one seen longest ago.
  const rank = (playerId: string, card: DealableCard): [number, number] => {
    const k = key(card.objective);
    const seenAt = historyByPlayer.get(playerId)?.get(k);
    if (playedInGame.has(k)) return [3, seenAt ?? 0];
    if (seenAt !== undefined) return [2, seenAt];
    return [!category || card.category === category ? 0 : 1, 0];
  };

  const freshOptions = (playerId: string) =>
    pool.filter((c) => rank(playerId, c)[0] === 0).length;
  const order = [...playerIds].sort(
    (a, b) => freshOptions(a) - freshOptions(b),
  );

  const taken = new Set<string>();
  const dealt = new Map<string, DealableCard>();
  for (const playerId of order) {
    let best: DealableCard | undefined;
    let bestRank: [number, number] = [Infinity, Infinity];
    for (const card of pool) {
      if (taken.has(key(card.objective))) continue;
      const r = rank(playerId, card);
      if (r[0] < bestRank[0] || (r[0] === bestRank[0] && r[1] < bestRank[1])) {
        best = card;
        bestRank = r;
      }
    }
    // pool.length >= players and each player takes one, so one is left.
    dealt.set(playerId, best!);
    taken.add(key(best!.objective));
  }
  return dealt;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
