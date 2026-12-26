"use client";

import { useState, useSyncExternalStore } from "react";
import {
  CursorTrail,
  Halftone,
  MeshGradient,
  Saturation,
  Shader,
} from "shaders/react";

// The riso palette (app/globals.css), so the background reads as the same
// two-color print as the rest of the app.
const RISO = {
  teal: "#00cecb",
  red: "#ff5e5b",
  yellow: "#ffed66",
  purple: "#9b5de5",
  cream: "#f7f5e6",
};

const between = (min: number, max: number) => min + Math.random() * (max - min);

function shuffle<T>(items: T[]): T[] {
  return items
    .map((item) => ({ item, key: Math.random() }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item);
}

/**
 * A fresh print for every page load: where the color blobs sit, which way
 * they swirl, which colors land where, and how the dot screens are rotated
 * and mis-registered. Without this the animation clock starts at zero each
 * time and every visit opens on the same pattern.
 */
function rollLook() {
  const inkPositions = [0.25, 0.5, 1];
  const inks = shuffle([RISO.yellow, RISO.teal, RISO.red]).map((color, i) => ({
    color,
    position: inkPositions[i] ?? 1,
  }));
  return {
    seed: Math.floor(between(0, 101)),
    count: Math.floor(between(5, 8)),
    swirl: between(0.25, 0.55) * (Math.random() < 0.5 ? -1 : 1),
    stops: [
      ...inks,
      { color: RISO.cream, position: 0 },
      { color: RISO.cream, position: 0.7 },
    ].sort((a, b) => a.position - b.position),
    // Rotating all four plates together keeps the screens' relative angles,
    // so the dots stay clean rather than turning into a muddy moiré.
    screenTurn: between(0, 90),
    misprintAngle: between(0, 360),
  };
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

/**
 * Home page background: a slowly swirling riso-colored gradient, printed as
 * slightly mis-registered halftone dots. Where the cursor (or a finger)
 * passes, the dots swell with more of the same ink and slip out of register.
 * Sits above the global floating blobs and below the page content and
 * paper-noise overlay.
 *
 * Heavy (~830KB gzipped, mostly the WebGPU shader compiler): load it through
 * HomeBackground, which skips browsers without WebGPU and defers the
 * download until the page is idle.
 */
export default function HomeShaderBackground() {
  // With reduced motion on, the print holds still: no drift, no cursor ink.
  const reducedMotion = usePrefersReducedMotion();
  // Fade in once the first frame is ready instead of popping in.
  const [ready, setReady] = useState(false);
  // Rolled once per mount; this component only renders on the client.
  const [look] = useState(rollLook);
  const fade = `transition-opacity duration-1000 ${ready ? "opacity-100" : "opacity-0"}`;
  return (
    <>
      <Shader
        className={`fixed inset-0 z-[2] pointer-events-none ${fade}`}
        onReady={() => setReady(true)}
        // The library reports usage to its maker by default; players' data
        // has no reason to leave the app.
        disableTelemetry
      >
        <Halftone
          style="cmyk"
          frequency={70}
          // Plates slip further out of register wherever the cursor has
          // just been, like a riso print knocked out of alignment.
          misprint={{
            type: "map",
            source: "cursor-ink",
            channel: "alpha",
            inputMin: 0,
            inputMax: 1,
            outputMin: 0.004,
            outputMax: 0.012,
          }}
          misprintAngle={look.misprintAngle}
          cyanAngle={15 + look.screenTurn}
          magentaAngle={75 + look.screenTurn}
          yellowAngle={look.screenTurn}
          blackAngle={45 + look.screenTurn}
          paperColor={RISO.cream}
          cyanColor={RISO.teal}
          magentaColor={RISO.red}
          yellowColor={RISO.yellow}
          blackColor={RISO.purple}
        >
          {/* Saturation boosted under the cursor: more of the same ink, so
              the dots there swell without changing color. */}
          <Saturation
            intensity={{
              type: "map",
              source: "cursor-ink",
              channel: "alpha",
              inputMin: 0,
              inputMax: 1,
              outputMin: 1,
              outputMax: 3,
            }}
          >
            <MeshGradient
              stops={look.stops}
              seed={look.seed}
              count={look.count}
              swirl={look.swirl}
              drift={0.6}
              speed={reducedMotion ? 0 : 0.4}
            />
          </Saturation>
        </Halftone>
        {/* Never seen itself (opacity 0): it only tracks where the cursor
            has been, to drive the saturation and misprint above. */}
        <CursorTrail
          id="cursor-ink"
          visible={!reducedMotion}
          opacity={0}
          radius={0.9}
          length={1.2}
          shrink={0.4}
          softness={0.6}
        />
      </Shader>
      {/* A soft paper-colored glow behind the centered content keeps the
          logo and text readable; the print stays lively at the edges. */}
      <div
        aria-hidden
        className={`fixed inset-0 z-[3] pointer-events-none ${fade}`}
        style={{
          background: `radial-gradient(ellipse 42% 48% at 50% 48%, ${RISO.cream}e6 0%, ${RISO.cream}b3 45%, transparent 100%)`,
        }}
      />
    </>
  );
}
