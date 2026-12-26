"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

// The riso palette (app/globals.css).
const RISO = {
  teal: "#00cecb",
  red: "#ff5e5b",
  yellow: "#ffed66",
  purple: "#9b5de5",
  cream: "#f7f5e6",
};
const INKS = [RISO.teal, RISO.red, RISO.yellow, RISO.purple];

/** Grid spacing between dots, in CSS pixels. */
const SPACING = 14;
/** How far the cursor reaches: dots inside get shoved out to this distance. */
const PUSH_RADIUS = 70;
/** Share of the cursor's speed a shoved dot picks up, so it slides a bit. */
const FLING = 0.25;
/** Per-frame velocity kept by a sliding dot; it stops soon, and stays put. */
const FRICTION = 0.86;
/** How far the second ink is printed out of register, in CSS pixels. */
const MISPRINT = 1.6;

const between = (min: number, max: number) => min + Math.random() * (max - min);

type Blob = {
  ink: number;
  /** Home position as a fraction of the screen, before swirling. */
  x: number;
  y: number;
  /** Wobble around home: amplitude (fraction of screen), speed, phase. */
  wobble: number;
  speed: number;
  phase: number;
  strength: number;
  /** Blob size relative to the others; uneven sizes curve the seams. */
  size: number;
};

type Dot = {
  /** Where the dot started; its size and ink are read from here. */
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
};

/**
 * A fresh print for every page load: where the ink blobs sit, which inks
 * they are, which way they swirl, and the angle of the dot grid.
 */
function rollLook() {
  const firstInk = Math.floor(between(0, INKS.length));
  const blobs: Blob[] = Array.from(
    { length: Math.floor(between(5, 8)) },
    (_, i) => ({
      // Cycle through the inks so every load uses all of them.
      ink: (firstInk + i) % INKS.length,
      x: between(-0.1, 1.1),
      y: between(-0.1, 1.1),
      wobble: between(0.05, 0.15),
      speed: between(0.05, 0.12),
      phase: between(0, Math.PI * 2),
      strength: between(0.8, 1.2),
      size: between(0.7, 1.35),
    }),
  );
  return {
    blobs,
    /** Radians per second the whole field turns around the screen center. */
    swirl: between(0.02, 0.04) * (Math.random() < 0.5 ? -1 : 1),
    gridAngle: between(0, Math.PI / 2),
    misprintAngle: between(0, Math.PI * 2),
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

/** Dots on a grid rotated by `angle`, covering a w×h screen. */
function layDots(w: number, h: number, angle: number): Dot[] {
  const dots: Dot[] = [];
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = w / 2;
  const cy = h / 2;
  const reach = Math.ceil(Math.hypot(w, h) / 2 / SPACING) + 1;
  for (let i = -reach; i <= reach; i++) {
    for (let j = -reach; j <= reach; j++) {
      const x = cx + (i * cos - j * sin) * SPACING;
      const y = cy + (i * sin + j * cos) * SPACING;
      if (x < -SPACING || x > w + SPACING || y < -SPACING || y > h + SPACING)
        continue;
      dots.push({ homeX: x, homeY: y, x, y, vx: 0, vy: 0 });
    }
  }
  return dots;
}

/**
 * Home page background: riso halftone dots whose size and ink follow a
 * slowly swirling field of color blobs. Every dot is its own grain of sand:
 * the cursor (or a finger) shoves the dots in its path aside, they slide a
 * little and stay where they land, carrying their bit of the picture with
 * them. Plain canvas 2D, so it works in every browser.
 *
 * Sits above the global floating blobs and below the page content and
 * paper-noise overlay.
 */
export function HomeBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  // Fade in once the first frame is drawn instead of popping in.
  const [ready, setReady] = useState(false);
  const [look] = useState(rollLook);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let w = 0;
    let h = 0;
    let dots: Dot[] = [];
    const start = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // A new screen size gets a fresh, smooth sandbox.
      dots = layDots(w, h, look.gridAngle);
    };
    resize();

    // Cursor path since the last frame, so fast swipes don't skip dots.
    let last: { x: number; y: number } | null = null;
    let pending: { x: number; y: number }[] = [];
    const onMove = (x: number, y: number) => pending.push({ x, y });
    const onPointerMove = (e: PointerEvent) => onMove(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) onMove(t.clientX, t.clientY);
    };
    // A new touch or re-entering the window starts a new stroke, instead
    // of plowing a line from wherever the last one ended.
    const lift = () => {
      last = null;
      pending = [];
    };

    const plow = () => {
      for (const p of pending) {
        const from = last ?? p;
        const dx = p.x - from.x;
        const dy = p.y - from.y;
        const steps = Math.max(
          1,
          Math.ceil(Math.hypot(dx, dy) / (PUSH_RADIUS / 3)),
        );
        for (let s = 1; s <= steps; s++) {
          const cx = from.x + (dx * s) / steps;
          const cy = from.y + (dy * s) / steps;
          for (const d of dots) {
            const ox = d.x - cx;
            const oy = d.y - cy;
            const dist2 = ox * ox + oy * oy;
            if (dist2 >= PUSH_RADIUS * PUSH_RADIUS) continue;
            // Shove the grain out to the edge of the cursor's reach...
            const dist = Math.sqrt(dist2) || 0.01;
            const nx = dist2 ? ox / dist : Math.random() - 0.5;
            const ny = dist2 ? oy / dist : Math.random() - 0.5;
            d.x = cx + nx * PUSH_RADIUS;
            d.y = cy + ny * PUSH_RADIUS;
            // ...and let it slide on a little in the swipe's direction.
            d.vx += (dx / steps) * FLING;
            d.vy += (dy / steps) * FLING;
          }
        }
        last = p;
      }
      pending = [];
    };

    const misX = Math.cos(look.misprintAngle) * MISPRINT;
    const misY = Math.sin(look.misprintAngle) * MISPRINT;
    const paths = INKS.map(() => new Path2D());

    const draw = (time: number) => {
      const t = (time - start) / 1000;
      const sigma2 = 2 * (0.13 * Math.max(w, h)) ** 2;
      const turn = look.swirl * t;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const centers = look.blobs.map((b) => {
        const bx = (b.x + Math.sin(t * b.speed + b.phase) * b.wobble - 0.5) * w;
        const by =
          (b.y + Math.cos(t * b.speed * 1.3 + b.phase) * b.wobble - 0.5) * h;
        return {
          x: w / 2 + bx * cos - by * sin,
          y: h / 2 + bx * sin + by * cos,
        };
      });

      for (let i = 0; i < paths.length; i++) paths[i] = new Path2D();
      const overprint = INKS.map(() => new Path2D());
      const maxR = SPACING * 0.56;

      for (const d of dots) {
        // Ink amount and color come from the dot's home in the picture.
        let total = 0;
        let best = 0;
        let bestInk = 0;
        let second = 0;
        let secondInk = 0;
        for (let i = 0; i < look.blobs.length; i++) {
          const b = look.blobs[i]!;
          const c = centers[i]!;
          const ox = d.homeX - c.x;
          const oy = d.homeY - c.y;
          const wgt =
            b.strength *
            Math.exp(-(ox * ox + oy * oy) / (sigma2 * b.size * b.size));
          total += wgt;
          if (wgt > best) {
            second = best;
            secondInk = bestInk;
            best = wgt;
            bestInk = b.ink;
          } else if (wgt > second) {
            second = wgt;
            secondInk = b.ink;
          }
        }
        // Mostly paper with soft ink islands, like the shader version had.
        const r = maxR * Math.min(1, total * 0.7);
        if (r < 0.5) continue;
        const main = paths[bestInk]!;
        main.moveTo(d.x + r, d.y);
        main.arc(d.x, d.y, r, 0, Math.PI * 2);
        // Where two inks meet, overprint the second one slightly off.
        if (second > 0.5 * best && secondInk !== bestInk) {
          const r2 = r * Math.sqrt(second / best) * 0.6;
          const x2 = d.x + misX;
          const y2 = d.y + misY;
          overprint[secondInk]!.moveTo(x2 + r2, y2);
          overprint[secondInk]!.arc(x2, y2, r2, 0, Math.PI * 2);
        }
      }

      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      for (let i = 0; i < INKS.length; i++) {
        ctx.fillStyle = INKS[i]!;
        ctx.fill(paths[i]!);
      }
      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = 0.7;
      for (let i = 0; i < INKS.length; i++) {
        ctx.fillStyle = INKS[i]!;
        ctx.fill(overprint[i]!);
      }
      ctx.globalAlpha = 1;
    };

    const step = () => {
      for (const d of dots) {
        if (d.vx === 0 && d.vy === 0) continue;
        d.x += d.vx;
        d.y += d.vy;
        d.vx *= FRICTION;
        d.vy *= FRICTION;
        if (Math.abs(d.vx) < 0.01 && Math.abs(d.vy) < 0.01) d.vx = d.vy = 0;
      }
    };

    // With reduced motion: one still print, no swirl and no pushing.
    if (reducedMotion) {
      const still = () => {
        draw(start);
        setReady(true);
      };
      const raf = requestAnimationFrame(still);
      const onResize = () => {
        resize();
        draw(start);
      };
      window.addEventListener("resize", onResize);
      return () => {
        cancelAnimationFrame(raf);
        window.removeEventListener("resize", onResize);
      };
    }

    let frame = 0;
    const loop = (time: number) => {
      plow();
      step();
      draw(time);
      if (frame++ === 0) setReady(true);
      raf = requestAnimationFrame(loop);
    };
    let raf = requestAnimationFrame(loop);

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchstart", lift, { passive: true });
    document.documentElement.addEventListener("pointerleave", lift);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchstart", lift);
      document.documentElement.removeEventListener("pointerleave", lift);
    };
  }, [look, reducedMotion]);

  const fade = `transition-opacity duration-1000 ${ready ? "opacity-100" : "opacity-0"}`;
  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden
        className={`fixed inset-0 z-[2] h-full w-full pointer-events-none ${fade}`}
      />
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
