// When a guess counts as the target. Exact-but-for-case was too strict:
// "Charlie's angels" missed "Charlie’s Angels" (curly apostrophe) and "Air
// Jordan" missed "Air Jordans". Partial answers ("fox" for "Fennec Fox")
// still don't count.

function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // accents
    .toLowerCase()
    .replace(/['’‘`]/g, "") // apostrophes: "charlie's" = "charlies"
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

/** Drops a plural ending from each longer word: "jordans" → "jordan". */
function singular(text: string): string {
  return text
    .split(" ")
    .map((w) =>
      w.length > 4 && w.endsWith("es") && !w.endsWith("ses")
        ? w.slice(0, -2)
        : w.length > 3 && w.endsWith("s") && !w.endsWith("ss")
          ? w.slice(0, -1)
          : w,
    )
    .join(" ");
}

/**
 * Whether `a` can become `b` in at most `limit` typos: inserting, deleting
 * or replacing one character, or swapping two adjacent ones ("flamnigo" →
 * "flamingo" is one typo, not two). This is Damerau–Levenshtein distance in
 * its "optimal string alignment" form, computed with the standard dynamic
 * programming table but keeping only the last three rows. Returns early only
 * when the lengths alone rule it out.
 */
function withinEdits(a: string, b: string, limit: number): boolean {
  if (Math.abs(a.length - b.length) > limit) return false;
  // Row i, column j: typos to turn the first i letters of a into the first
  // j letters of b. Row 0 is building b from nothing: j insertions.
  let prevPrev: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      cur[j] = Math.min(
        prev[j]! + 1, // delete a letter of a
        cur[j - 1]! + 1, // insert a letter of b
        prev[j - 1]! + (same ? 0 : 1), // keep or replace
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cur[j] = Math.min(cur[j]!, prevPrev[j - 2]! + 1); // swap a pair
      }
    }
    prevPrev = prev;
    prev = cur;
  }
  return prev[b.length]! <= limit;
}

/**
 * Whether a guess names the target. Ignores case, accents, apostrophes,
 * punctuation and a leading article; accepts singular/plural variants; and
 * forgives one typo in answers of six or more letters.
 */
export function isCorrectGuess(guess: string, target: string): boolean {
  const g = normalize(guess);
  const t = normalize(target);
  if (!g || !t) return false;
  if (g === t || singular(g) === singular(t)) return true;
  return t.replace(/ /g, "").length >= 6 && withinEdits(g, t, 1);
}
