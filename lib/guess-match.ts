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

/** Edit distance, capped: returns limit + 1 once it's clearly further. */
function withinEdits(a: string, b: string, limit: number): boolean {
  if (Math.abs(a.length - b.length) > limit) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j]! + 1,
        cur[j - 1]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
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
