"use client";

import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  RoomProvider,
  useMyPresence,
  useStorage,
  useOthers,
  useSelf,
  PHASE,
} from "@/liveblocks.config";
import type { GuessEntry, GamePhase } from "@/liveblocks.config";
import { useSession } from "@/hooks/useSession";
import { useRouter } from "next/navigation";
import { DevPanel } from "@/components/game/DevPanel";
import { RoomMusicSync } from "@/components/game/RoomMusicSync";
import { UsernameModal } from "@/components/game/UsernameModal";
import { RoomErrorBoundary } from "@/components/game/RoomErrorBoundary";
import Link from "next/link";
import { useRoundData } from "@/hooks/useRoundData";
import { useGameTimer } from "@/hooks/useGameTimer";
import { useStorageMutations } from "@/hooks/useStorageMutations";
import { useGameMeta } from "@/hooks/useGameMeta";
import { useGameActions } from "@/hooks/useGameActions";
import { PHASE_SPRING } from "@/components/ui/motion-presets";
import { DEFAULT_GUESS_SECONDS, DEFAULT_PROMPT_SECONDS } from "@/lib/phases";
import { log } from "@/lib/logger";
import { PhaseRouter } from "./PhaseRouter";

function GameRoom({
  code,
  showDevPanel,
}: {
  code: string;
  showDevPanel: boolean;
}) {
  const { user } = useSession();
  const self = useSelf();
  const others = useOthers();
  const router = useRouter();

  const gamePhase = useStorage((root) => root.gamePhase);
  const currentPromptIndex = useStorage((root) => root.currentPromptIndex);
  const timerEndsAt = useStorage((root) => root.timerEndsAt);
  const selectedCategory = useStorage((root) => root.selectedCategory);
  const roundNumber = useStorage((root) => root.roundNumber);
  const newGameCode = useStorage((root) => root.newGameCode);
  const currentGuesses = useStorage((root) => root.currentGuesses);
  // Rooms created before these settings existed don't have them in storage.
  const promptSeconds =
    useStorage((root) => root.promptSeconds) ?? DEFAULT_PROMPT_SECONDS;
  const guessSeconds =
    useStorage((root) => root.guessSeconds) ?? DEFAULT_GUESS_SECONDS;
  const aiPlayer = useStorage((root) => root.aiPlayer) ?? false;
  const aiUserId = useStorage((root) => root.aiUserId) ?? "";
  const aiSubmitted = useStorage((root) => root.aiSubmitted) ?? false;

  const [myPresence, setMyPresence] = useMyPresence();
  const hasSubmittedPrompt = myPresence?.hasSubmittedPrompt ?? false;

  const storageLoaded = gamePhase !== null;

  // The DB row is the authority on who hosts. This used to be mirrored into
  // Liveblocks storage by the host, but that write could be lost when two
  // players connected to a brand-new room at once, leaving nobody as host.
  const { categories, hostUserId, aiAvailable } = useGameMeta(code);
  const isHost = Boolean(hostUserId) && self?.id === hostUserId;

  const mutations = useStorageMutations();
  const {
    setGamePhase,
    setTimerEndsAt,
    setCurrentPromptIndex,
    setSelectedCategory,
    setPromptSeconds,
    setGuessSeconds,
    clearGuesses,
  } = mutations;

  const {
    handleStart,
    handleNewGame,
    handleGuessSubmitted,
    handlePromptSubmitted,
    handleSkipGeneration,
  } = useGameActions({
    code,
    selectedCategory,
    promptSeconds,
    guessSeconds,
    aiPlayer,
    setMyPresence,
    storageMutations: mutations,
  });

  const handlePlayAgain = async () => {
    const allUserIds = [self?.id, ...others.map((o) => o.id)].filter(
      (id): id is string => Boolean(id),
    );
    await handleStart(allUserIds);
  };

  // Set username on join
  useEffect(() => {
    if (user) {
      setMyPresence({
        username: user.username,
        ...(user.imageUrl !== undefined && { imageUrl: user.imageUrl }),
        isReady: false,
        hasSubmittedPrompt: false,
      });
    }
  }, [user, setMyPresence]);

  // Non-host clients follow the host into a freshly created game.
  useEffect(() => {
    if (newGameCode && newGameCode !== code) {
      router.push(`/game/${newGameCode}`);
    }
  }, [newGameCode, code, router]);

  const {
    myAssignment,
    prompts,
    roundScores,
    cumulativeScores,
    promptBreakdowns,
    fetchError,
  } = useRoundData({ gamePhase, code, setMyPresence });

  useGameTimer({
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
  });

  // Skip timer when all players have submitted their prompts.
  const allSubmitted =
    gamePhase === PHASE.PROMPTING &&
    self?.presence.hasSubmittedPrompt &&
    others.every((o) => o.presence.hasSubmittedPrompt) &&
    (!aiPlayer || aiSubmitted);

  useEffect(() => {
    if (
      isHost &&
      allSubmitted &&
      timerEndsAt &&
      timerEndsAt > Date.now() + 500
    ) {
      setTimerEndsAt(Date.now());
    }
  }, [isHost, allSubmitted, timerEndsAt, setTimerEndsAt]);

  // Skip timer when every eligible guesser (everyone but the image owner)
  // has gotten the current image right.
  const allGuessed = (() => {
    if (gamePhase !== PHASE.GUESSING) return false;
    if (!prompts || currentPromptIndex == null) return false;
    const current = prompts[currentPromptIndex];
    if (!current) return false;
    const guesserIds = [
      self?.id,
      ...others.map((o) => o.id),
      aiPlayer ? aiUserId : undefined,
    ].filter((id): id is string => Boolean(id) && id !== current.userId);
    if (guesserIds.length === 0) return false;
    const correctIds = new Set(
      (currentGuesses ?? []).filter((g) => g.isCorrect).map((g) => g.userId),
    );
    return guesserIds.every((id) => correctIds.has(id));
  })();

  useEffect(() => {
    if (isHost && allGuessed && timerEndsAt && timerEndsAt > Date.now() + 500) {
      setTimerEndsAt(Date.now());
    }
  }, [isHost, allGuessed, timerEndsAt, setTimerEndsAt]);

  // The host asks the server to have the AI player guess each new image
  // (once per image). Waits for the guessing timer so the AI can pace its
  // guesses across the real window.
  const aiGuessRequested = useRef(new Set<string>());
  useEffect(() => {
    if (!isHost || !aiPlayer || gamePhase !== PHASE.GUESSING) return;
    if (!prompts || currentPromptIndex == null || !timerEndsAt) return;
    const current = prompts[currentPromptIndex];
    if (!current || current.userId === aiUserId) return;
    if (aiGuessRequested.current.has(current.promptId)) return;
    aiGuessRequested.current.add(current.promptId);
    fetch(`/api/games/${code}/ai/guess`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        promptId: current.promptId,
        promptIndex: currentPromptIndex,
        category: selectedCategory ?? "",
      }),
    }).catch((error) => log.error("ai-player", "Guess request failed", error));
  }, [
    isHost,
    aiPlayer,
    aiUserId,
    gamePhase,
    prompts,
    currentPromptIndex,
    timerEndsAt,
    code,
    selectedCategory,
  ]);

  if (!storageLoaded) {
    return (
      <div className="relative z-10 min-h-screen text-foreground flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full mx-auto mb-4" />
          <p className="text-gray-600">Connecting to room...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative z-10 min-h-screen text-foreground">
      <RoomMusicSync />
      {showDevPanel && (
        <DevPanel
          code={code}
          hostUserId={hostUserId}
          prompts={prompts}
          onExpireTimer={() => setTimerEndsAt(Date.now())}
          onSetPhase={(phase: GamePhase) => setGamePhase(phase)}
        />
      )}
      <nav className="border-b border-border/10 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="text-xl font-bold tracking-tight hover:opacity-80 transition-opacity"
          >
            Draw<span className="text-primary">lulu</span>
          </Link>
          {roundNumber != null && roundNumber > 1 && (
            <span className="text-sm text-gray-500">Round {roundNumber}</span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-600">{myPresence?.username}</span>
        </div>
      </nav>

      <main className="flex flex-col items-center justify-center p-4 sm:p-8 min-h-[calc(100vh-57px)]">
        <AnimatePresence mode="wait">
          <motion.div
            key={gamePhase ?? "loading"}
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.97 }}
            transition={PHASE_SPRING}
            className="flex flex-col items-center justify-center w-full"
          >
            <PhaseRouter
              gamePhase={gamePhase}
              isHost={isHost}
              code={code}
              currentPromptIndex={currentPromptIndex}
              currentGuesses={currentGuesses}
              roundNumber={roundNumber}
              selectedCategory={selectedCategory}
              myAssignment={myAssignment}
              prompts={prompts}
              roundScores={roundScores}
              cumulativeScores={cumulativeScores}
              promptBreakdowns={promptBreakdowns}
              fetchError={fetchError}
              hasSubmittedPrompt={hasSubmittedPrompt}
              categories={categories}
              aiAvailable={aiAvailable}
              promptSeconds={promptSeconds}
              guessSeconds={guessSeconds}
              onStart={handleStart}
              onSelectCategory={setSelectedCategory}
              onSelectPromptSeconds={setPromptSeconds}
              onSelectGuessSeconds={setGuessSeconds}
              onPromptSubmitted={handlePromptSubmitted}
              onGuessSubmitted={handleGuessSubmitted}
              onSkipGeneration={handleSkipGeneration}
              onPlayAgain={handlePlayAgain}
              onNewGame={handleNewGame}
            />
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}

function GamePageInner({
  code,
  showDevPanel,
}: {
  code: string;
  showDevPanel: boolean;
}) {
  const { user, loading, refresh } = useSession();

  if (loading) {
    return (
      <div className="relative z-10 min-h-screen text-foreground flex items-center justify-center">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!user) {
    return (
      <AnimatePresence>
        <UsernameModal onComplete={() => refresh()} />
      </AnimatePresence>
    );
  }

  return (
    <RoomErrorBoundary>
      <RoomProvider
        id={`game-${code}`}
        initialPresence={{
          username: "",
          isReady: false,
          hasSubmittedPrompt: false,
        }}
        initialStorage={{
          gamePhase: PHASE.LOBBY,
          currentPromptIndex: 0,
          timerEndsAt: null,
          currentGuesses: [] satisfies GuessEntry[],
          selectedCategory: "",
          promptSeconds: DEFAULT_PROMPT_SECONDS,
          guessSeconds: DEFAULT_GUESS_SECONDS,
          roundNumber: 1,
          newGameCode: "",
          musicStartedAt: null,
          aiPlayer: false,
        }}
      >
        <GameRoom code={code} showDevPanel={showDevPanel} />
      </RoomProvider>
    </RoomErrorBoundary>
  );
}

export default function GamePage({
  code,
  showDevPanel,
}: {
  code: string;
  showDevPanel: boolean;
}) {
  return <GamePageInner code={code} showDevPanel={showDevPanel} />;
}
