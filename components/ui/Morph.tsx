"use client";

import { TextMorph, type TextMorphProps } from "torph/react";

/**
 * Text that morphs in place when it changes (button labels, counters, the
 * timer). Thin wrapper over torph's `TextMorph` so app-wide defaults live in
 * one spot. Children must be plain text — build strings with template
 * literals rather than mixing in elements.
 */
export function Morph({
  as = "span",
  respectReducedMotion = true,
  ...rest
}: TextMorphProps) {
  return (
    <TextMorph as={as} respectReducedMotion={respectReducedMotion} {...rest} />
  );
}
