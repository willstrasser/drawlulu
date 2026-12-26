"use client";

import { useEffect, useState, type ComponentType } from "react";

type GpuNavigator = Navigator & {
  gpu?: { requestAdapter(): Promise<unknown> };
};

/**
 * Loads the interactive shader background (~830KB gzipped) after the page
 * has loaded and gone idle, and only where WebGPU actually works. Everyone
 * else keeps the global floating blobs. A plain import() inside the effect,
 * rather than next/dynamic, so Next doesn't preload the chunk with the page.
 */
export function HomeBackground() {
  const [Background, setBackground] = useState<ComponentType | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // Some browsers expose navigator.gpu without a usable adapter.
      const adapter = await (navigator as GpuNavigator).gpu
        ?.requestAdapter()
        .catch(() => null);
      if (!adapter || cancelled) return;
      const mod = await import("./HomeShaderBackground");
      if (!cancelled) setBackground(() => mod.default);
    };
    // After the page has fully loaded (fonts, images), then when idle.
    let idleId: number | undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const whenIdle = () => {
      if ("requestIdleCallback" in window) {
        idleId = window.requestIdleCallback(() => void load(), {
          timeout: 2000,
        });
      } else {
        timeoutId = setTimeout(() => void load(), 500);
      }
    };
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("load", whenIdle);
      if (idleId !== undefined) window.cancelIdleCallback(idleId);
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    };
  }, []);

  return Background ? <Background /> : null;
}
