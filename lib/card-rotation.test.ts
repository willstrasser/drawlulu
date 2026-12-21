import { describe, expect, it } from "vitest";
import {
  LARGE_CATEGORIES,
  normalizeObjective,
  pickCardsToSilence,
  planRefill,
  splitRefill,
  type CardUsage,
} from "./card-rotation";

function deck(category: string, n: number, uses: number[] = []): CardUsage[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${category}-${i}`,
    category,
    uses: uses[i] ?? 0,
    lastUsedAt: uses[i] ? new Date(2026, 8, 1 + i) : null,
  }));
}

describe("pickCardsToSilence", () => {
  it("silences every recently used card when the category has room", () => {
    const cards = deck("Movies", 20, [1, 0, 2]);
    expect(pickCardsToSilence(cards, 8).sort()).toEqual([
      "Movies-0",
      "Movies-2",
    ]);
  });

  it("never drops a category below the floor, keeping the least-played back", () => {
    const cards = deck("Music", 10, [1, 3, 2, 1]);
    // Room for 2 silences (10 → 8): the two most-played go.
    expect(pickCardsToSilence(cards, 8)).toEqual(["Music-1", "Music-2"]);
  });

  it("breaks ties on uses by most recent play", () => {
    const cards = deck("Tech", 9, [1, 1, 1]);
    expect(pickCardsToSilence(cards, 8)).toEqual(["Tech-2"]);
  });

  it("applies the floor per category", () => {
    const cards = [...deck("A", 5, [1, 1]), ...deck("B", 12, [1, 1])];
    expect(pickCardsToSilence(cards, 8).sort()).toEqual(["B-0", "B-1"]);
  });

  it("silences nothing when nothing was played", () => {
    expect(pickCardsToSilence(deck("Places", 30), 8)).toEqual([]);
  });

  it("keeps a large category at its own, higher floor", () => {
    const floor = LARGE_CATEGORIES.get("Animals")!;
    const uses = Array.from({ length: 25 }, () => 1);
    const cards = deck("Animals", floor + 3, uses);
    expect(pickCardsToSilence(cards, 8)).toHaveLength(3);
  });
});

describe("planRefill", () => {
  it("fills categories up to the target and caps the total", () => {
    const { deficits, total } = planRefill(
      new Map([
        ["Music", 5],
        ["Tech", 15],
        ["Holidays", 10],
      ]),
      true,
      12,
    );
    expect(Object.fromEntries(deficits)).toEqual({ Music: 7, Holidays: 2 });
    expect(total).toBe(9);
  });

  it("still generates a few cards when nothing is short but people are playing", () => {
    expect(planRefill(new Map([["Movies", 30]]), true, 12).total).toBe(3);
  });

  it("generates nothing when idle and nothing is short", () => {
    expect(planRefill(new Map([["Movies", 30]]), false, 12).total).toBe(0);
  });

  it("fills a large category up to its own target", () => {
    const target = LARGE_CATEGORIES.get("Animals")!;
    const { deficits } = planRefill(new Map([["Animals", 20]]), false, 12);
    expect(deficits.get("Animals")).toBe(target - 20);
  });

  it("still fills real shortfalls while idle, without padding", () => {
    expect(planRefill(new Map([["Music", 11]]), false, 12).total).toBe(1);
  });

  it("caps generation per run", () => {
    expect(
      planRefill(
        new Map([
          ["A", 0],
          ["B", 0],
        ]),
        true,
        12,
      ).total,
    ).toBe(12);
  });

  it("ignores the test category", () => {
    const { deficits } = planRefill(new Map([["Test Category", 2]]), true, 12);
    expect(deficits.size).toBe(0);
  });
});

describe("splitRefill", () => {
  const plan = (total: number, deficits: [string, number][]) => ({
    total,
    deficits: new Map(deficits),
  });

  it("keeps a small refill as one batch", () => {
    const batches = splitRefill(plan(4, [["Music", 4]]), 6);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.total).toBe(4);
  });

  it("splits evenly and gives each category to exactly one batch", () => {
    const batches = splitRefill(
      plan(12, [
        ["Music", 7],
        ["Holidays", 7],
        ["Tech", 1],
        ["Myths", 5],
      ]),
      6,
    );
    expect(batches.map((b) => b.total)).toEqual([6, 6]);
    const assigned = batches.flatMap((b) => [...b.deficits.keys()]).sort();
    expect(assigned).toEqual(["Holidays", "Music", "Myths", "Tech"]);
    // Largest needs land in different batches.
    expect(batches[0]!.deficits.has("Music")).toBe(true);
    expect(batches[1]!.deficits.has("Holidays")).toBe(true);
  });

  it("spreads an uneven total, larger batches first", () => {
    expect(splitRefill(plan(7, []), 6).map((b) => b.total)).toEqual([4, 3]);
  });

  it("returns no batches when there is nothing to generate", () => {
    expect(splitRefill(plan(0, []), 6)).toEqual([]);
  });
});

describe("normalizeObjective", () => {
  it("treats case, punctuation, accents and a leading 'The' as equal", () => {
    expect(normalizeObjective("The Matrix")).toBe(normalizeObjective("matrix"));
    expect(normalizeObjective("Beyoncé")).toBe(normalizeObjective("beyonce"));
    expect(normalizeObjective("Spider-Man: No Way Home")).toBe(
      "spider man no way home",
    );
  });
});
