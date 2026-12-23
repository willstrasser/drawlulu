import { describe, expect, it } from "vitest";
import { isTrolled, trollPrompt } from "./troll";

describe("isTrolled", () => {
  it.each([null, undefined, "", "   ", "zootopia", "  bababa  "])(
    "trolls %j",
    (prompt) => {
      expect(isTrolled(prompt)).toBe(true);
    },
  );

  it.each(["two words", "A glowing ___ in the sky", "cat\tnap"])(
    "lets %j through",
    (prompt) => {
      expect(isTrolled(prompt)).toBe(false);
    },
  );
});

describe("trollPrompt", () => {
  it("asks for someone failing to draw the target", () => {
    expect(trollPrompt("Sloth")).toBe(
      "A sorry person trying to render Sloth with AI, but failing",
    );
  });
});
