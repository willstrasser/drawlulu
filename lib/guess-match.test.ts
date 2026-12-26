import { describe, expect, it } from "vitest";
import { isCorrectGuess } from "./guess-match";

describe("isCorrectGuess", () => {
  it.each([
    // Real misses from production that should have counted.
    ["charlies angels", "Charlie’s Angels"],
    ["Charlie's angels", "Charlie’s Angels"],
    ["Air Jordan", "Air Jordans"],
    ["matrix", "The Matrix"],
    // Variants of the same answer.
    ["PIZZA", "Pizza"],
    ["  pizza!  ", "Pizza"],
    ["Pokemon", "Pokémon"],
    ["Spider Man", "Spider-Man"],
    ["tacos", "Taco"],
    ["boxes", "Box"],
    ["Big Ben.", "Big Ben"],
    // One typo in a longer answer.
    ["Flamingp", "Flamingo"],
    ["Fleetwod Mac", "Fleetwood Mac"],
    // Two adjacent letters swapped counts as one typo.
    ["flamnigo", "Flamingo"],
    ["charlei's angels", "Charlie’s Angels"],
  ])("accepts %j for %j", (guess, target) => {
    expect(isCorrectGuess(guess, target)).toBe(true);
  });

  it.each([
    // Partial answers still miss (real production guesses).
    ["fox", "Fennec Fox"],
    ["burger", "Cheeseburger"],
    ["blizzard", "Blizzard of 2026"],
    ["jordan", "Michael Jordan"],
    // Short words need to be exact (bar case/plurals).
    ["car", "Cat"],
    ["sun", "Son"],
    // Plurals don't over-trim.
    ["glass", "Glasses"],
    // Two typos are too many, swaps included.
    ["flmanigo", "Flamingo"],
    ["flamnigp", "Flamingo"],
    ["", "Pizza"],
  ])("rejects %j for %j", (guess, target) => {
    expect(isCorrectGuess(guess, target)).toBe(false);
  });
});
