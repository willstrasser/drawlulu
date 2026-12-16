import { describe, expect, it } from "vitest";
import { dealCards, type DealableCard } from "./deal-cards";

const card = (objective: string, category = "Movies"): DealableCard => ({
  objective,
  category,
  taboos: [],
});

// Deterministic "random" so the shuffle is reproducible.
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const history = (entries: Record<string, Record<string, number>>) =>
  new Map(
    Object.entries(entries).map(([p, seen]) => [
      p,
      new Map(Object.entries(seen)),
    ]),
  );

const deal = (
  overrides: Partial<Parameters<typeof dealCards>[0]> & {
    cards: DealableCard[];
  },
) =>
  dealCards({
    playerIds: ["a", "b"],
    category: "Movies",
    historyByPlayer: new Map(),
    playedInGame: new Set(),
    random: seeded(),
    ...overrides,
  });

describe("dealCards", () => {
  it("never deals a player a card they've had while new ones remain", () => {
    const cards = ["Jaws", "Alien", "Heat", "Up"].map((o) => card(o));
    for (let seed = 1; seed <= 50; seed++) {
      const dealt = deal({
        cards,
        historyByPlayer: history({ a: { jaws: 1, alien: 2, heat: 3 } }),
        random: seeded(seed),
      })!;
      expect(dealt.get("a")!.objective).toBe("Up");
      expect(dealt.get("b")!.objective).not.toBe("Up");
    }
  });

  it("goes to another category before repeating a card", () => {
    const dealt = deal({
      playerIds: ["a"],
      cards: [card("Jaws"), card("Adele", "Music")],
      historyByPlayer: history({ a: { jaws: 1 } }),
    })!;
    expect(dealt.get("a")!.objective).toBe("Adele");
  });

  it("repeats the card seen longest ago once the deck is exhausted", () => {
    const dealt = deal({
      playerIds: ["a"],
      cards: [card("Jaws"), card("Alien"), card("Heat")],
      historyByPlayer: history({ a: { jaws: 300, alien: 100, heat: 200 } }),
    })!;
    expect(dealt.get("a")!.objective).toBe("Alien");
  });

  it("treats objectives case-insensitively", () => {
    const dealt = deal({
      playerIds: ["a"],
      cards: [card("The Matrix"), card("Heat")],
      historyByPlayer: history({ a: { "the matrix": 1 } }),
    })!;
    expect(dealt.get("a")!.objective).toBe("Heat");
  });

  it("prefers a repeat for the player over a card already played this game", () => {
    const dealt = deal({
      playerIds: ["a"],
      cards: [card("Jaws"), card("Alien")],
      historyByPlayer: history({ a: { jaws: 1 } }),
      playedInGame: new Set(["alien"]),
    })!;
    expect(dealt.get("a")!.objective).toBe("Jaws");
  });

  it("deals distinct cards across players", () => {
    const cards = ["Jaws", "Alien", "Heat"].map((o) => card(o));
    const dealt = deal({ playerIds: ["a", "b", "c"], cards })!;
    const objectives = [...dealt.values()].map((c) => c.objective);
    expect(new Set(objectives).size).toBe(3);
  });

  it("lets the player with the fewest fresh options pick first", () => {
    // Only Up is new to "a"; "b" could take it but has Heat too.
    for (let seed = 1; seed <= 50; seed++) {
      const dealt = deal({
        cards: [card("Jaws"), card("Heat"), card("Up")],
        historyByPlayer: history({ a: { jaws: 1, heat: 1 }, b: { jaws: 1 } }),
        random: seeded(seed),
      })!;
      expect(dealt.get("a")!.objective).toBe("Up");
      expect(dealt.get("b")!.objective).toBe("Heat");
    }
  });

  it("skips excluded categories unless chosen", () => {
    const cards = [card("Sun", "Test Category"), card("Jaws")];
    const excludedCategories = new Set(["Test Category"]);
    expect(
      deal({ playerIds: ["a"], cards, excludedCategories })!.get("a")!
        .objective,
    ).toBe("Jaws");
    expect(
      deal({
        playerIds: ["a"],
        cards,
        excludedCategories,
        category: "Test Category",
      })!.get("a")!.objective,
    ).toBe("Sun");
  });

  it("deals from every category when none is chosen", () => {
    const dealt = deal({
      playerIds: ["a"],
      category: undefined,
      cards: [card("Jaws"), card("Adele", "Music")],
      historyByPlayer: history({ a: { jaws: 1 } }),
    })!;
    expect(dealt.get("a")!.objective).toBe("Adele");
  });

  it("returns null when there are fewer cards than players", () => {
    expect(deal({ cards: [card("Jaws")] })).toBeNull();
  });
});
