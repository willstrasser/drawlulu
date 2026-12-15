"use client";

import { useEffect, useState } from "react";
import { TextMorph, useTextMorph, type TextMorphProps } from "torph/react";
import { mask } from "torph/plugins/mask";
import { blur } from "torph/plugins/blur";
import { odometer } from "torph/plugins/odometer";
import { countup } from "torph/plugins/countup";

// A softer spring than odometer's default, which settles in ~120ms and is
// easy to miss; this rolls for ~250ms, well inside a one-second timer tick.
const DIGIT_SPRING = { stiffness: 140, damping: 20 };

export type MorphVariant =
  "label" | "status" | "count" | "countdown" | "countup";

/**
 * How text moves when it changes. torph's default (classic) is a quick
 * crossfade that barely reads on short labels, so every use picks one of
 * these instead.
 *
 * - label:     buttons and headings — new text slides up through a mask
 * - status:    soft status lines — letters rise out of a blur
 * - count:     small counters — digits turn like an odometer
 * - countdown: timers — odometer that always turns downward
 * - countup:   scores — counts through the values on the way
 *
 * Numbers must be passed bare (`{n}`, not `` `${n}s` ``): a suffix makes torph
 * treat the value as a word and crossfade it. Put units outside the morph.
 */
const VARIANTS: Record<
  MorphVariant,
  Pick<TextMorphProps, "plugins" | "duration" | "ease">
> = {
  label: { plugins: [mask()], duration: 450 },
  status: { plugins: [blur()], duration: 500 },
  count: { plugins: [odometer()], ease: DIGIT_SPRING },
  countdown: { plugins: [odometer({ trend: "down" })], ease: DIGIT_SPRING },
  countup: { plugins: [countup({ time: 900 })], duration: 400 },
};

type MorphProps = Omit<TextMorphProps, "plugins"> & { variant?: MorphVariant };

/** Text that morphs in place when it changes. Children must be plain text. */
export function Morph({
  variant = "label",
  as = "span",
  respectReducedMotion = true,
  ...rest
}: MorphProps) {
  return (
    <TextMorph
      as={as}
      {...VARIANTS[variant]}
      respectReducedMotion={respectReducedMotion}
      {...rest}
    />
  );
}

type MorphInProps = {
  /** What shows first (server render included). */
  from: string;
  /** What it morphs into once `delayMs` has passed after mount. */
  to: string;
  delayMs?: number;
  variant?: MorphVariant;
  className?: string;
  "aria-label"?: string;
};

/**
 * Renders `from`, then morphs to `to` after mount — for values that should
 * arrive with motion (a score counting up, a word being revealed). torph only
 * animates changes, so a plain <Morph> would just render the final value.
 * React sets the initial HTML once; torph owns the text after that.
 */
export function MorphIn({
  from,
  to,
  delayMs = 0,
  variant = "label",
  className,
  "aria-label": ariaLabel,
}: MorphInProps) {
  const { ref, update } = useTextMorph({
    ...VARIANTS[variant],
    respectReducedMotion: true,
  });
  const [initialHtml] = useState(() => ({ __html: escapeHtml(from) }));

  useEffect(() => {
    // torph treats its first update as the starting value and doesn't
    // animate it, so seed `from` before morphing to `to`.
    update(from);
    const t = setTimeout(() => update(to), delayMs);
    return () => clearTimeout(t);
  }, [from, to, delayMs, update]);

  return (
    <span
      ref={ref}
      className={className}
      aria-label={ariaLabel ?? to}
      dangerouslySetInnerHTML={initialHtml}
    />
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
