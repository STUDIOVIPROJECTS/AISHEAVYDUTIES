import { useEffect, useRef, useState } from 'react';

interface AnimatedNumberOptions {
  decimals?: number;
  durationMs?: number;
}

export function useAnimatedNumber(
  target: number,
  { decimals = 2, durationMs = 900 }: AnimatedNumberOptions = {}
): number {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const factor = Math.pow(10, Math.max(0, decimals));
  const roundedTarget = Math.round(safeTarget * factor) / factor;

  const [displayValue, setDisplayValue] = useState<number>(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return roundedTarget;
    }
    return 0;
  });

  const currentRef = useRef<number>(displayValue);

  useEffect(() => {
    const startVal = currentRef.current;
    if (Math.abs(roundedTarget - startVal) < 0.5 / factor) {
      currentRef.current = roundedTarget;
      setDisplayValue(roundedTarget);
      return;
    }

    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      currentRef.current = roundedTarget;
      setDisplayValue(roundedTarget);
      return;
    }

    let rafId = 0;
    let startTime: number | null = null;
    const duration = Math.max(150, durationMs);

    const step = (timestamp: number) => {
      if (startTime === null) startTime = timestamp;
      const elapsed = timestamp - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const raw = startVal + (roundedTarget - startVal) * eased;
      const next = progress >= 1 ? roundedTarget : Math.round(raw * factor) / factor;

      currentRef.current = next;
      setDisplayValue(next);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [roundedTarget, factor, durationMs]);

  return displayValue;
}
