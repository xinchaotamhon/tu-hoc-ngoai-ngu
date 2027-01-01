import type { WordRef } from "../atlas/types";
import type { CardMemory } from "../store/cardMemory";
import { matchesVerbForm, primaryVerbForm, verbFormCandidates } from "./irregularVerbs";
import { lookupCardIrregularVerb } from "./pos";
import type { StudyMode, VerbStage } from "./studyAudio";
import { clean, same } from "./typing";

export const THINK_SECONDS_OPTIONS = [3, 5, 7] as const;
export type ThinkSeconds = (typeof THINK_SECONDS_OPTIONS)[number];

export interface QuickVerbStepMeta {
  irreg: NonNullable<ReturnType<typeof lookupCardIrregularVerb>>;
  stage: VerbStage;
  expected: string;
  displayTarget: string;
  candidates: string[];
}

/**
 * Return V1 -> V2 -> V3 metadata for primary-verb irregular cards in word mode.
 * Returns null in sentence modes and for noun/adjective homographs (e.g. `wind` = gió).
 */
export function getQuickVerbStepMeta(
  studyMode: StudyMode,
  word: WordRef,
  stage: VerbStage,
): QuickVerbStepMeta | null {
  if (studyMode !== "word") return null;
  const irreg = lookupCardIrregularVerb(word);
  if (!irreg) return null;
  const expected = stage === 0 ? word.word : stage === 1 ? irreg.v2 : irreg.v3;
  return {
    irreg,
    stage,
    expected,
    displayTarget: primaryVerbForm(expected),
    candidates: verbFormCandidates(expected),
  };
}

/** Evaluate learner input against an active irregular-verb stage (accepting slash variants like `was / were`). */
export function evaluateQuickVerbInput(
  next: string,
  stepMeta: QuickVerbStepMeta,
): { matched: boolean; mismatch: string | null } {
  const normNext = clean(next);
  const normDisplay = clean(stepMeta.displayTarget);
  const matched =
    matchesVerbForm(next, stepMeta.expected) ||
    (normNext.length >= normDisplay.length && same(next.trimEnd(), stepMeta.displayTarget));
  if (matched) return { matched: true, mismatch: null };
  if (next.length === 0) return { matched: false, mismatch: null };
  const lowered = normNext.trim().toLowerCase().replace(/\s+/g, " ");
  if (!lowered) {
    return { matched: false, mismatch: "khoảng trắng" };
  }
  const validPrefix = stepMeta.candidates.some((c) => c.startsWith(lowered));
  if (validPrefix) return { matched: false, mismatch: null };
  const last = Array.from(next).at(-1) ?? "";
  return { matched: false, mismatch: last === " " ? "khoảng trắng" : last };
}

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
