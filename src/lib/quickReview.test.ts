import assert from "node:assert/strict";
import test from "node:test";
import type { WordRef } from "../atlas/types";
import type { CardMemory } from "../store/cardMemory";
import {
  advanceOnPass,
  buildQuickReviewQueue,
  requeueCurrent,
  sanitizeThinkSeconds,
  shouldTriggerMilestone,
  stripLeadingPos,
} from "./quickReview";

const makeWord = (id: string, order: number): WordRef => ({
  id,
  word: id,
  zh: `n. ${id}`,
  ipa: `/${id}/`,
  cefr: 0,
  topic: 0,
  media: 0,
  pos: ["n."],
  order,
});

const makeMem = (due: number): CardMemory => ({
  stage: 1,
  reps: 1,
  misses: 0,
  pace: 1,
  due,
  last: due - 60_000,
});

test("sanitizeThinkSeconds accepts only 3, 5, 7 and defaults to 5", () => {
  assert.equal(sanitizeThinkSeconds(3), 3);
  assert.equal(sanitizeThinkSeconds("7"), 7);
  assert.equal(sanitizeThinkSeconds(5), 5);
  assert.equal(sanitizeThinkSeconds(10), 5);
  assert.equal(sanitizeThinkSeconds(null), 5);
  assert.equal(sanitizeThinkSeconds("bad"), 5);
});

test("buildQuickReviewQueue prioritizes due cards, then new cards, then full fallback", () => {
  const now = 1_000_000;
  const a = makeWord("a", 0);
  const b = makeWord("b", 1);
  const c = makeWord("c", 2);

  // Due cards come first
  assert.deepEqual(
    buildQuickReviewQueue([a, b, c], { b: makeMem(now - 500), c: makeMem(now + 500) }, now).map((w) => w.id),
    ["b"],
  );

  // No due cards -> unlearned cards
  assert.deepEqual(
    buildQuickReviewQueue([a, b, c], { a: makeMem(now + 500) }, now).map((w) => w.id),
    ["b", "c"],
  );

  // All scheduled in future -> fallback to all visible items
  assert.deepEqual(
    buildQuickReviewQueue(
      [a, b],
      { a: makeMem(now + 500), b: makeMem(now + 900) },
      now,
    ).map((w) => w.id),
    ["a", "b"],
  );
});

test("requeueCurrent and advanceOnPass update conveyor queue immutably", () => {
  const q = ["a", "b", "c"];
  assert.deepEqual(requeueCurrent(q), ["b", "c", "a"]);
  assert.deepEqual(requeueCurrent(["only"]), ["only"]);
  assert.deepEqual(requeueCurrent([]), []);
  assert.deepEqual(advanceOnPass(q), ["b", "c"]);
  assert.deepEqual(advanceOnPass([]), []);
  assert.deepEqual(q, ["a", "b", "c"]);
});

test("shouldTriggerMilestone fires only when crossing a positive multiple of 10", () => {
  assert.equal(shouldTriggerMilestone(0, 9), false);
  assert.equal(shouldTriggerMilestone(9, 10), true);
  assert.equal(shouldTriggerMilestone(10, 10), false);
  assert.equal(shouldTriggerMilestone(10, 11), false);
  assert.equal(shouldTriggerMilestone(19, 20), true);
  assert.equal(shouldTriggerMilestone(9, 12), true);
});

test("stripLeadingPos strips English POS prefixes while keeping fallback text", () => {
  assert.equal(stripLeadingPos("n. Thư viện"), "Thư viện");
  assert.equal(stripLeadingPos("v./n. Chạy; cuộc chạy"), "Chạy; cuộc chạy");
  assert.equal(stripLeadingPos("Bình minh"), "Bình minh");
});
