"use client";

import { useCallback, useEffect, useRef } from "react";
import { PHASE } from "@/liveblocks.config";
import type { GamePhase } from "@/liveblocks.config";
import type { PromptEntry } from "@/lib/game-types";
import { log } from "@/lib/logger";

const DRAFT_GRACE_MS = 1500;

type UseGameTimerProps = {
  isHost: boolean;
  code: string;
  gamePhase: GamePhase | null;
  currentPromptIndex: number | null;
  prompts: PromptEntry[] | null;
  timerEndsAt: number | null;
  guessSeconds: number;
  setGamePhase: (phase: GamePhase) => void;
  setTimerEndsAt: (endsAt: number | null) => void;
  setCurrentPromptIndex: (index: number) => void;
  clearGuesses: () => void;
};

export function useGameTimer({
  isHost,
  code,
  gamePhase,
  currentPromptIndex,
  prompts,
  timerEndsAt,
  guessSeconds,
  setGamePhase,
  setTimerEndsAt,
  setCurrentPromptIndex,
  clearGuesses,
}: UseGameTimerProps): void {
  const phaseTransitionRef = useRef(false);
  const gamePhaseRef = useRef(gamePhase);
  const currentPromptIndexRef = useRef(currentPromptIndex);
  const promptsRef = useRef(prompts);
  const guessSecondsRef = useRef(guessSeconds);

  // Keep refs in sync
  useEffect(() => {
    gamePhaseRef.current = gamePhase;
    currentPromptIndexRef.current = currentPromptIndex;
    promptsRef.current = prompts;
    guessSecondsRef.current = guessSeconds;
  }, [gamePhase, currentPromptIndex, prompts, guessSeconds]);

  const handleTimerEnd = useCallback(async () => {
    if (phaseTransitionRef.current) return;
    phaseTransitionRef.current = true;

    const phase = gamePhaseRef.current;
    const idx = currentPromptIndexRef.current ?? 0;
    const currentPrompts = promptsRef.current;
    const guessMs = guessSecondsRef.current * 1000;

    if (phase === PHASE.PROMPTING) {
      setGamePhase(PHASE.GENERATING);
      setTimerEndsAt(null);

      // Give players' last-second prompt drafts (see usePromptDraft) a moment
      // to land before generation reads them.
      await new Promise((r) => setTimeout(r, DRAFT_GRACE_MS));

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 90_000);
        try {
          await fetch(`/api/games/${code}/generate`, {
            method: "POST",
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timeout);
        }
      } catch (e) {
        log.error(
          "useGameTimer",
          "Image generation failed, advancing anyway",
          e,
        );
      }
      // Always advance — images that failed show "No image generated"
      setCurrentPromptIndex(0);
      clearGuesses();
      setGamePhase(PHASE.GUESSING);
      setTimerEndsAt(Date.now() + guessMs);
    } else if (phase === PHASE.GUESSING) {
      setGamePhase(PHASE.REVEALING);
      setTimerEndsAt(Date.now() + 7000);
    } else if (phase === PHASE.REVEALING) {
      const nextIndex = idx + 1;
      clearGuesses();
      if (currentPrompts && nextIndex < currentPrompts.length) {
        setCurrentPromptIndex(nextIndex);
        setGamePhase(PHASE.GUESSING);
        setTimerEndsAt(Date.now() + guessMs);
      } else {
        setGamePhase(PHASE.SCOREBOARD);
        setTimerEndsAt(null);
      }
    }

    phaseTransitionRef.current = false;
  }, [code, setGamePhase, setTimerEndsAt, setCurrentPromptIndex, clearGuesses]);

  useEffect(() => {
    if (!isHost || !timerEndsAt) return;

    const timeLeft = timerEndsAt - Date.now();
    // Always use setTimeout — even when expired — to defer the mutation call
    // to a separate macrotask. This avoids calling mutations synchronously in
    // the same React effect cycle that just wrote to Liveblocks storage (e.g.
    // the allSubmitted early-skip), which can throw "storage not loaded".
    const timeout = setTimeout(handleTimerEnd, Math.max(0, timeLeft));
    return () => clearTimeout(timeout);
  }, [isHost, timerEndsAt, handleTimerEnd]);
}
