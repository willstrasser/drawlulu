"use client";

import { useState, useSyncExternalStore } from "react";
import { CursorRipples, Halftone, MeshGradient, Shader } from "shaders/react";

// The riso palette (app/globals.css), so the background reads as the same
// two-color print as the rest of the app.
const RISO = {
  teal: "#00cecb",
  red: "#ff5e5b",
  yellow: "#ffed66",
  purple: "#9b5de5",
  cream: "#f7f5e6",
};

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
 * slightly mis-registered halftone dots, that ripples like jelly wherever
 * the cursor (or a finger) moves. Sits above the global floating blobs and
 * below the page content and paper-noise overlay.
 *
 * Heavy (~830KB gzipped, mostly the WebGPU shader compiler): load it through
 * HomeBackground, which skips browsers without WebGPU and defers the
 * download until the page is idle.
 */
export default function HomeShaderBackground() {
  // With reduced motion on, the print holds still: no drift, no ripples.
  const reducedMotion = usePrefersReducedMotion();
  // Fade in once the first frame is ready instead of popping in.
  const [ready, setReady] = useState(false);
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
        <CursorRipples
          intensity={reducedMotion ? 0 : 14}
          decay={6}
          radius={0.6}
          chromaticSplit={2}
        >
          <Halftone
            style="cmyk"
            frequency={70}
            misprint={0.004}
            misprintAngle={30}
            paperColor={RISO.cream}
            cyanColor={RISO.teal}
            magentaColor={RISO.red}
            yellowColor={RISO.yellow}
            blackColor={RISO.purple}
          >
            <MeshGradient
              stops={[
                { color: RISO.cream, position: 0 },
                { color: RISO.yellow, position: 0.25 },
                { color: RISO.teal, position: 0.5 },
                { color: RISO.cream, position: 0.7 },
                { color: RISO.red, position: 1 },
              ]}
              count={6}
              swirl={0.4}
              drift={0.6}
              speed={reducedMotion ? 0 : 0.4}
            />
          </Halftone>
        </CursorRipples>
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
