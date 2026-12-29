import type { WordRef } from "../atlas/types";
import type { CardMemory } from "../store/cardMemory";

export const THINK_SECONDS_OPTIONS = [3, 5, 7] as const;
export type ThinkSeconds = (typeof THINK_SECONDS_OPTIONS)[number];

export function sanitizeThinkSeconds(raw: unknown): ThinkSeconds {
  const n = Number(raw);
  if (n === 3 || n === 5 || n === 7) return n;
  return 5;
}

/**
 * Build the conveyor review queue from the currently visible Atlas items.
 * Prioritizes due cards first; otherwise uses cards not yet scheduled into the future,
 * falling back to all visible items so the conveyor never starts empty when items exist.
 */
export function buildQuickReviewQueue(
  items: readonly WordRef[],
  atlasMemory: Readonly<Record<string, CardMemory>>,
  now: number,
): WordRef[] {
  const due: WordRef[] = [];
  const active: WordRef[] = [];
  for (const w of items) {
    const mem = atlasMemory[w.id];
    if (mem && mem.due <= now) {
      due.push(w);
    } else if (!mem) {
      active.push(w);
    }
  }
  if (due.length > 0) return due;
  if (active.length > 0) return active;
  return [...items];
}

/** Move the timed-out or skipped card to the back of the conveyor without mutating input. */
export function requeueCurrent<T>(queue: readonly T[]): T[] {
  if (queue.length <= 1) return [...queue];
  return [...queue.slice(1), queue[0]];
}

/** Remove the mastered card from the front of the conveyor without mutating input. */
export function advanceOnPass<T>(queue: readonly T[]): T[] {
  if (queue.length === 0) return [];
  return queue.slice(1);
}

/** True only when crossing a positive multiple of `step` (e.g., 9 -> 10, 19 -> 20). */
export function shouldTriggerMilestone(prevCount: number, nextCount: number, step = 10): boolean {
  if (step <= 0 || nextCount <= prevCount || nextCount <= 0) return false;
  return Math.floor(nextCount / step) > Math.floor(Math.max(0, prevCount) / step);
}

/** Remove leading English POS prefixes (`n.`, `v.`, `adj.`, `n./v.`) so meaning hints do not spoil recall. */
export function stripLeadingPos(zh: string): string {
  const cleaned = zh
    .replace(/^(?:\s*(?:n|v|vt|vi|adj|adv|prep|conj|pron|det|num|int|interj|aux|abbr)\.\s*[,/]?\s*)+/i, "")
    .trim();
  return cleaned || zh;
}
