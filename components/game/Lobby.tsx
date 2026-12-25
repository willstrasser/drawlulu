"use client";

import {
  useMutation,
  useOthers,
  useSelf,
  useStorage,
} from "@/liveblocks.config";
import { AI_PLAYER_NAME } from "@/lib/ai-constants";
import { PlayerList } from "./PlayerList";
import { motion } from "motion/react";
import { useEffect, useState, useTransition } from "react";
import { log } from "@/lib/logger";
import { StampButton } from "@/components/ui/StampButton";
import { PhaseShell } from "@/components/ui/PhaseShell";
import { Morph } from "@/components/ui/Morph";
import type { CategorySummary } from "@/lib/api/types";
import { GUESS_SECONDS_OPTIONS, PROMPT_SECONDS_OPTIONS } from "@/lib/phases";

type LobbyProps = {
  roomCode: string;
  isHost: boolean;
  onStart: (playerUserIds: string[]) => Promise<void>;
  categories: CategorySummary[];
  /** False when AI Gateway credit is too low to offer the AI player. */
  aiAvailable: boolean;
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
  promptSeconds: number;
  guessSeconds: number;
  onSelectPromptSeconds: (seconds: number) => void;
  onSelectGuessSeconds: (seconds: number) => void;
};

/** Styles for a selectable lobby option (category or time limit). */
function optionClass(selected: boolean, isHost: boolean) {
  return selected
    ? "bg-primary text-white border-border"
    : isHost
      ? "bg-accent/10 border-accent text-accent hover:bg-accent/20"
      : "bg-surface/60 border-border/10 text-gray-500 cursor-default";
}

export function Lobby({
  roomCode,
  isHost,
  onStart,
  categories,
  aiAvailable,
  selectedCategory,
  onSelectCategory,
  promptSeconds,
  guessSeconds,
  onSelectPromptSeconds,
  onSelectGuessSeconds,
}: LobbyProps) {
  const others = useOthers();
  const self = useSelf();
  const [starting, startStarting] = useTransition();
  const aiPlayer = useStorage((root) => root.aiPlayer) ?? false;
  const setAiPlayer = useMutation(({ storage }, enabled: boolean) => {
    storage.set("aiPlayer", enabled);
  }, []);

  // Out of credit: switch the AI player off so the lobby count stays honest.
  useEffect(() => {
    if (isHost && aiPlayer && !aiAvailable) setAiPlayer(false);
  }, [isHost, aiPlayer, aiAvailable, setAiPlayer]);

  const handleStart = () => {
    if (!self) return;
    const playerUserIds = [self.id, ...others.map((o) => o.id)].filter(
      Boolean,
    ) as string[];
    startStarting(async () => {
      try {
        await onStart(playerUserIds);
      } catch (e) {
        log.error("Lobby", "Failed to start", e);
      }
    });
  };

  // The AI player counts, so one person can play against it.
  const playerCount = others.length + 1 + (aiPlayer && aiAvailable ? 1 : 0);
  const canStart = isHost && playerCount >= 2 && selectedCategory !== "";

  return (
    <PhaseShell width="full" density="comfortable">
      <div className="text-center">
        <h1 className="text-3xl font-bold mb-2 text-foreground">Game Lobby</h1>
        <div className="flex items-center justify-center gap-2">
          <span className="text-gray-600">Room Code:</span>
          <span className="text-2xl font-mono font-bold tracking-widest bg-surface/60 backdrop-blur-sm border-2 border-border/10 px-4 py-2 rounded-lg">
            {roomCode}
          </span>
        </div>
        <CopyInviteLink />
      </div>

      <div className="w-full max-w-sm">
        <PlayerList />
        {isHost && (
          <button
            type="button"
            onClick={() => setAiPlayer(!aiPlayer)}
            disabled={!aiAvailable}
            className="mt-2 w-full rounded-lg border-2 border-dashed border-accent/40 px-3 py-2 text-sm font-medium text-accent hover:bg-accent/10 transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-transparent"
          >
            <Morph variant="status">
              {!aiAvailable
                ? `${AI_PLAYER_NAME} is out of credits right now`
                : aiPlayer
                  ? `Remove ${AI_PLAYER_NAME}`
                  : `Add ${AI_PLAYER_NAME} (AI player)`}
            </Morph>
          </button>
        )}
      </div>

      <div className="w-full max-w-sm">
        <h3 className="text-sm font-medium text-gray-600 mb-3 uppercase tracking-wide text-center">
          {isHost ? "Choose a Category" : "Category"}
        </h3>
        <div className="flex flex-wrap justify-center gap-2">
          {categories.map((cat, i) => (
            <motion.button
              key={cat.name}
              onClick={() => isHost && onSelectCategory(cat.name)}
              disabled={!isHost}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors border-2 ${optionClass(
                selectedCategory === cat.name,
                isHost,
              )}`}
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{
                type: "spring",
                stiffness: 450,
                damping: 28,
                delay: i * 0.04,
              }}
              {...(isHost && { whileTap: { scale: 0.92 } })}
            >
              {cat.name}
              <span
                className="ml-1.5 tabular-nums opacity-60"
                title={`${cat.cardCount} cards`}
              >
                {cat.cardCount}
              </span>
            </motion.button>
          ))}
        </div>
        {!isHost && (
          <p className="text-gray-500 text-xs text-center mt-2">
            <Morph variant="status">
              {selectedCategory
                ? `Host picked ${selectedCategory}`
                : "Waiting for host to pick a category..."}
            </Morph>
          </p>
        )}
      </div>

      <div className="w-full max-w-sm">
        <h3 className="text-sm font-medium text-gray-600 mb-3 uppercase tracking-wide text-center">
          Time Limits
        </h3>
        <div className="flex flex-col gap-2">
          <TimeLimitPicker
            label="Prompting"
            options={PROMPT_SECONDS_OPTIONS}
            value={promptSeconds}
            isHost={isHost}
            onSelect={onSelectPromptSeconds}
          />
          <TimeLimitPicker
            label="Guessing"
            options={GUESS_SECONDS_OPTIONS}
            value={guessSeconds}
            isHost={isHost}
            onSelect={onSelectGuessSeconds}
          />
        </div>
      </div>

      {isHost ? (
        <StampButton
          onClick={handleStart}
          disabled={!canStart || starting}
          variant="primary"
          size="lg"
        >
          <Morph>
            {starting
              ? "Starting..."
              : playerCount < 2
                ? "Need at least 2 players"
                : !selectedCategory
                  ? "Select a category"
                  : "Start Game"}
          </Morph>
        </StampButton>
      ) : (
        <p className="text-gray-600">Waiting for host to start the game...</p>
      )}
    </PhaseShell>
  );
}

function TimeLimitPicker({
  label,
  options,
  value,
  isHost,
  onSelect,
}: {
  label: string;
  options: readonly number[];
  value: number;
  isHost: boolean;
  onSelect: (seconds: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-gray-600">{label}</span>
      <div className="flex gap-1.5" role="group" aria-label={label}>
        {options.map((seconds) => (
          <button
            key={seconds}
            type="button"
            onClick={() => isHost && onSelect(seconds)}
            disabled={!isHost}
            aria-pressed={value === seconds}
            className={`px-2.5 py-1 rounded-lg text-sm font-medium tabular-nums transition-colors border-2 ${optionClass(
              value === seconds,
              isHost,
            )}`}
          >
            {seconds}s
          </button>
        ))}
      </div>
    </div>
  );
}

function CopyInviteLink() {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (typeof window === "undefined") return;
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Fallback for non-HTTPS / older browsers: select a temporary input.
      const input = document.createElement("input");
      input.value = url;
      document.body.appendChild(input);
      input.select();
      try {
        document.execCommand("copy");
      } catch {
        /* swallow — UI will simply not flip to "Copied!" */
        document.body.removeChild(input);
        return;
      }
      document.body.removeChild(input);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-live="polite"
      className="mt-2 inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-foreground transition-colors"
    >
      <LinkIcon />
      <Morph variant="status">{copied ? "Copied!" : "Copy invite link"}</Morph>
    </button>
  );
}

function LinkIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}
