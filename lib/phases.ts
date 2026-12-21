export const PHASE = {
  LOBBY: "lobby",
  PROMPTING: "prompting",
  GENERATING: "generating",
  GUESSING: "guessing",
  REVEALING: "revealing",
  SCOREBOARD: "scoreboard",
} as const;

export type GamePhase = (typeof PHASE)[keyof typeof PHASE];

/** Time limits the host can pick in the lobby, in seconds. */
export const PROMPT_SECONDS_OPTIONS = [30, 45, 60, 90] as const;
export const GUESS_SECONDS_OPTIONS = [15, 20, 30, 45, 60] as const;
export const DEFAULT_PROMPT_SECONDS = 60;
export const DEFAULT_GUESS_SECONDS = 30;
