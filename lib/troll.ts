// Players who don't really write a prompt get trolled: instead of their
// (missing) prompt, the AI is asked to draw someone failing at the task, and
// that image is what everyone guesses from.

/** Fewer than two words (including nothing at all) counts as no real prompt. */
export function isTrolled(prompt: string | null | undefined): boolean {
  return (prompt ?? "").trim().split(/\s+/).filter(Boolean).length < 2;
}

export function trollPrompt(targetWord: string): string {
  return `A sorry person trying to render ${targetWord} with AI, but failing`;
}
