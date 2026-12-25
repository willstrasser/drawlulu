import { describe, expect, it } from "vitest";
import { guessDelaysMs, parseGuesses, parsePromptReply } from "./ai-player";

describe("parseGuesses", () => {
  it("reads a JSON array, trimming and de-duplicating", () => {
    expect(
      parseGuesses('["Pizza", " pizza ", "Bagel", "Frisbee", "Disc"]'),
    ).toEqual(["Pizza", "Bagel", "Frisbee"]);
  });

  it("tolerates text around the JSON", () => {
    expect(parseGuesses('Sure! ["Moon","Sun"] hope that helps')).toEqual([
      "Moon",
      "Sun",
    ]);
  });

  it("returns nothing for unusable replies", () => {
    expect(parseGuesses("I think it's a pizza")).toEqual([]);
    expect(parseGuesses("[not json]")).toEqual([]);
    expect(parseGuesses('[1, null, ""]')).toEqual([]);
  });
});

describe("guessDelaysMs", () => {
  it("spreads guesses across the window", () => {
    expect(guessDelaysMs(30_000, 3)).toEqual([9_000, 16_500, 24_000]);
  });

  it("keeps every guess at least 1.5s before the end", () => {
    expect(guessDelaysMs(4_000, 3)).toEqual([1_200, 2_200, 2_500]);
  });

  it("only schedules as many guesses as it has", () => {
    expect(guessDelaysMs(30_000, 1)).toEqual([9_000]);
  });
});

describe("parsePromptReply", () => {
  it("reads the structured prompt", () => {
    expect(parsePromptReply('{"prompt":" A winged goddess sprinting "}')).toBe(
      "A winged goddess sprinting",
    );
  });

  it("keeps only the first line of a plain reply, dropping self-talk", () => {
    expect(
      parsePromptReply(
        "A winged goddess sprinting up marble steps\n\nWait, that's 16 words, fine.",
      ),
    ).toBe("A winged goddess sprinting up marble steps");
  });
});
