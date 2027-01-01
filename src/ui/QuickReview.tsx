import { Pause, Play, RotateCcw, SkipForward, Volume2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Atlas, WordRef } from "../atlas/types";
import { play, stopAudio } from "../lib/audio";
import {
  advanceOnPass,
  evaluateQuickVerbInput,
  getQuickVerbStepMeta,
  requeueCurrent,
  stripLeadingPos,
  THINK_SECONDS_OPTIONS,
  type ThinkSeconds,
} from "../lib/quickReview";
import { cue } from "../lib/sound";
import {
  resolveStudyAudio,
  resolveVerbFormAudio,
  type StudyAudioTarget,
  type StudyMode,
  type VerbStage,
} from "../lib/studyAudio";
import { clean, firstMismatchChar, promptCells, same } from "../lib/typing";
import { CARD_STAGE_LABELS, type CardMemory } from "../store/cardMemory";
import { dayKey } from "../store/progressSync";
import { Illustration } from "./Illustration";
import { HistoryCaptionReveal } from "./HistoryCaptionReveal";

const MIN_PASS_DWELL_MS = 650;
const POST_AUDIO_GAP_MS = 220;
const SINGLE_AUDIO_CAP_MS = 2500;
const SENTENCE_AUDIO_CAP_MS = 4500;
const VERB_FORM_AUDIO_CAP_MS = 1800;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function playWithCap(target: StudyAudioTarget, capMs: number): Promise<void> {
  return Promise.race([
    play(target.url, target.text, target.accent).then(() => undefined),
    sleep(capMs),
  ]);
}

function formatTimerLabel(
  cardDone: boolean,
  hasTyped: boolean,
  paused: boolean,
  revealed: boolean,
  remainingMs: number,
  verbStageLabel: string | null,
): string {
  if (cardDone) return "✓ Chuyển thẻ...";
  if (verbStageLabel && hasTyped) return verbStageLabel;
  if (hasTyped) return "Đang gõ...";
  if (paused) return "Tạm dừng";
  if (revealed) return "Đã xem đáp án";
  return `${(remainingMs / 1000).toFixed(1)}s`;
}

export function QuickReview({
  atlas,
  initialQueue,
  studyMode,
  sentences,
  accent,
  hideArt,
  hideAudio,
  meaningCue,
  thinkSeconds,
  onChangeThinkSeconds,
  onPassCard,
  onMissCard,
  onClose,
}: {
  atlas: Atlas;
  initialQueue: readonly WordRef[];
  studyMode: StudyMode;
  sentences: Record<string, [string, string]> | null;
  accent: "uk" | "us";
  hideArt: boolean;
  hideAudio: boolean;
  meaningCue: boolean;
  thinkSeconds: ThinkSeconds;
  onChangeThinkSeconds: (sec: ThinkSeconds) => void;
  onPassCard: (id: string) => CardMemory;
  onMissCard: (id: string) => { memory: CardMemory; demoted: boolean };
  onClose: () => void;
}) {
  const [queue, setQueue] = useState<WordRef[]>(() => [...initialQueue]);
  const [passedCount, setPassedCount] = useState(0);
  const [requeuedCount, setRequeuedCount] = useState(0);
  const [typed, setTyped] = useState("");
  const [irregStage, setIrregStage] = useState<VerbStage>(0);
  const [hasTyped, setHasTyped] = useState(false);
  const [paused, setPaused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [cardDone, setCardDone] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [remainingMs, setRemainingMs] = useState(() => thinkSeconds * 1000);

  const inputRef = useRef<HTMLInputElement>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const playbackGenRef = useRef(0);
  const historyExpandedRef = useRef(false);
  const pendingAdvanceRef = useRef(false);
  const current = queue[0] ?? null;

  const isSentence = studyMode !== "word";
  const sentencePair = current ? sentences?.[current.id] : undefined;
  const sentenceEn = sentencePair?.[0] || "";
  const sentenceZh = sentencePair?.[1] || "";
  const stepMeta = current ? getQuickVerbStepMeta(studyMode, current, irregStage) : null;
  const wIrreg = stepMeta?.irreg ?? null;
  const target = current
    ? stepMeta
      ? stepMeta.displayTarget
      : isSentence
        ? sentenceEn || current.word
        : current.word
    : "";
  const promptTarget = useMemo(() => {
    if (!stepMeta) return target;
    const lowered = clean(typed).trim().toLowerCase();
    if (lowered) {
      const hit = stepMeta.candidates.find((c) => c.startsWith(lowered));
      if (hit) return hit;
    }
    return stepMeta.displayTarget;
  }, [stepMeta, target, typed]);

  const cueMeaning = useMemo(() => {
    if (!current) return "";
    if (isSentence) return sentenceZh || stripLeadingPos(current.zh);
    return stripLeadingPos(current.zh);
  }, [current, isSentence, sentenceZh]);

  const currentAudio = useMemo(() => {
    if (!current) return null;
    return resolveStudyAudio(atlas, studyMode, current, sentenceEn, accent);
  }, [atlas, studyMode, current, sentenceEn, accent]);

  const cancelPendingPlaybackAndAdvance = () => {
    playbackGenRef.current += 1;
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    pendingAdvanceRef.current = false;
  };

  const resetCardFields = (sec: ThinkSeconds = thinkSeconds) => {
    setTyped("");
    setIrregStage(0);
    setHasTyped(false);
    setRevealed(false);
    setCardDone(false);
    setErrorText(null);
    setRemainingMs(sec * 1000);
    historyExpandedRef.current = false;
    pendingAdvanceRef.current = false;
  };

  const playCompletedAudio = async (
    word: WordRef,
    irreg: NonNullable<typeof wIrreg> | null,
    fallback: StudyAudioTarget | null,
    gen: number,
  ): Promise<void> => {
    if (irreg) {
      const stages: readonly VerbStage[] = [0, 1, 2];
      for (const stage of stages) {
        if (playbackGenRef.current !== gen) return;
        const formAudio = resolveVerbFormAudio(atlas, word, irreg, stage, accent);
        await playWithCap(formAudio, VERB_FORM_AUDIO_CAP_MS);
      }
      return;
    }
    if (!fallback) return;
    await playWithCap(fallback, isSentence ? SENTENCE_AUDIO_CAP_MS : SINGLE_AUDIO_CAP_MS);
  };

  const advancePassedCardNow = () => {
    cancelPendingPlaybackAndAdvance();
    stopAudio();
    setQueue((q) => advanceOnPass(q));
    resetCardFields();
    inputRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    return () => {
      playbackGenRef.current += 1;
      if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current);
      stopAudio();
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.add("is-locked");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("is-locked");
    };
  }, [onClose]);

  // External audio + focus side effects strictly when front card changes (never on V1->V2->V3 step change)
  useEffect(() => {
    if (!current) return;
    if (!hideAudio && currentAudio) {
      void play(currentAudio.url, currentAudio.text, currentAudio.accent);
    }
    const raf = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, [current?.id, hideAudio, currentAudio]);

  const handleRequeue = () => {
    if (!current) return;
    if (cardDone) {
      advancePassedCardNow();
      return;
    }
    cancelPendingPlaybackAndAdvance();
    stopAudio();
    setRequeuedCount((c) => c + 1);
    setQueue((q) => requeueCurrent(q));
    resetCardFields();
    inputRef.current?.focus({ preventScroll: true });
  };

  // Think-time countdown runs strictly BEFORE the first keystroke so long words/verbs are never cut off mid-typing.
  useEffect(() => {
    if (!current || paused || hasTyped || cardDone || revealed) return;
    const id = window.setInterval(() => {
      setRemainingMs((prev) => Math.max(0, prev - 100));
    }, 100);
    return () => window.clearInterval(id);
  }, [current, paused, hasTyped, cardDone, revealed]);

  // Trigger conveyor requeue outside state updater (StrictMode safe) when timer reaches zero.
  useEffect(() => {
    if (!current || paused || hasTyped || cardDone || revealed || remainingMs > 0) return;
    const t = window.setTimeout(() => {
      cancelPendingPlaybackAndAdvance();
      setRequeuedCount((c) => c + 1);
      setQueue((q) => requeueCurrent(q));
      resetCardFields();
    }, 0);
    return () => window.clearTimeout(t);
  }, [current, paused, hasTyped, cardDone, revealed, remainingMs, thinkSeconds]);

  const handleSpeedChange = (sec: ThinkSeconds) => {
    onChangeThinkSeconds(sec);
    if (!hasTyped && !cardDone) setRemainingMs(sec * 1000);
    inputRef.current?.focus({ preventScroll: true });
  };

  const handleReveal = () => {
    if (!current || cardDone) return;
    onMissCard(current.id);
    setRevealed(true);
    setErrorText(null);
    cancelPendingPlaybackAndAdvance();
    const gen = playbackGenRef.current;
    void playCompletedAudio(current, wIrreg, currentAudio, gen);
  };

  const handleReplay = () => {
    if (!current) return;
    cancelPendingPlaybackAndAdvance();
    const gen = playbackGenRef.current;
    if ((cardDone || revealed) && wIrreg) {
      void playCompletedAudio(current, wIrreg, currentAudio, gen);
    } else if (stepMeta) {
      const stageAudio = resolveVerbFormAudio(atlas, current, stepMeta.irreg, irregStage, accent);
      void play(stageAudio.url, stageAudio.text, stageAudio.accent);
    } else if (currentAudio) {
      void play(currentAudio.url, currentAudio.text, currentAudio.accent);
    }
    inputRef.current?.focus({ preventScroll: true });
  };

  const replayIrregChip = (stage: VerbStage) => {
    if (!current || !wIrreg) return;
    cancelPendingPlaybackAndAdvance();
    const formAudio = resolveVerbFormAudio(atlas, current, wIrreg, stage, accent);
    void play(formAudio.url, formAudio.text, formAudio.accent);
    inputRef.current?.focus({ preventScroll: true });
  };

  const handleHistoryToggle = (open: boolean) => {
    historyExpandedRef.current = open;
    if (!open && pendingAdvanceRef.current && cardDone) {
      pendingAdvanceRef.current = false;
      if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = window.setTimeout(() => {
        advancePassedCardNow();
      }, POST_AUDIO_GAP_MS);
    }
  };

  const handleInputChange = (next: string) => {
    if (!current || cardDone || revealed) return;
    if (!hasTyped && next.length > 0) setHasTyped(true);

    let matched = false;
    let mismatch: string | null = null;
    if (stepMeta) {
      const verdict = evaluateQuickVerbInput(next, stepMeta);
      matched = verdict.matched;
      mismatch = verdict.mismatch;
    } else {
      const normNext = clean(next);
      const normTarget = clean(target);
      matched = normNext.length >= normTarget.length && same(next.trimEnd(), target);
      if (!matched) mismatch = firstMismatchChar(next, target);
    }

    if (matched) {
      if (stepMeta && stepMeta.stage < 2) {
        const nextStage = (stepMeta.stage + 1) as 1 | 2;
        if (!hideAudio) {
          void cue("correct");
          const nextAudio = resolveVerbFormAudio(atlas, current, stepMeta.irreg, nextStage, accent);
          void play(nextAudio.url, nextAudio.text, nextAudio.accent);
        }
        setTyped("");
        setErrorText(null);
        setIrregStage(nextStage);
        requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
        return;
      }

      setTyped(next);
      setCardDone(true);
      setErrorText(null);
      setPassedCount((c) => c + 1);
      onPassCard(current.id);
      if (!hideAudio) void cue("correct");

      // Always pronounce the finished word/triad (even in visual/meaning hideAudio modes) and wait for playback before advancing.
      cancelPendingPlaybackAndAdvance();
      const gen = playbackGenRef.current;
      const startedAt = Date.now();
      void playCompletedAudio(current, wIrreg, currentAudio, gen).then(() => {
        if (playbackGenRef.current !== gen) return;
        const elapsed = Date.now() - startedAt;
        const waitMs = Math.max(POST_AUDIO_GAP_MS, MIN_PASS_DWELL_MS - elapsed);
        if (historyExpandedRef.current) {
          pendingAdvanceRef.current = true;
          return;
        }
        advanceTimerRef.current = window.setTimeout(() => {
          if (playbackGenRef.current !== gen) return;
          if (historyExpandedRef.current) {
            pendingAdvanceRef.current = true;
            return;
          }
          setQueue((q) => advanceOnPass(q));
          resetCardFields();
          advanceTimerRef.current = null;
        }, waitMs);
      });
      return;
    }

    if (mismatch) {
      const res = onMissCard(current.id);
      if (!hideAudio) void cue("wrong");
      setTyped("");
      setErrorText(
        res.demoted
          ? `Sai quá 3 lần — lùi mốc ${CARD_STAGE_LABELS[res.memory.stage]}`
          : `Sai '${mismatch}' (${res.memory.misses}/3) — gõ lại từ đầu`,
      );
      return;
    }

    if (errorText) setErrorText(null);
    setTyped(next);
  };

  const handleRestart = () => {
    cancelPendingPlaybackAndAdvance();
    stopAudio();
    setQueue([...initialQueue]);
    setPassedCount(0);
    setRequeuedCount(0);
    setPaused(false);
    resetCardFields();
  };

  const pct = Math.max(0, Math.min(100, (remainingMs / (thinkSeconds * 1000)) * 100));
  const totalCount = initialQueue.length;
  const donePct = totalCount > 0 ? Math.round((passedCount / totalCount) * 100) : 0;
  const todayLabel = dayKey();
  const verbStageLabel = wIrreg ? `V${irregStage + 1} (${irregStage + 1}/3)` : null;
  const timerLabel = formatTimerLabel(cardDone, hasTyped, paused, revealed, remainingMs, verbStageLabel);
  const inputPlaceholder = wIrreg
    ? irregStage === 0
      ? "Gõ V1 (nguyên mẫu)..."
      : irregStage === 1
        ? "Gõ V2 (quá khứ đơn)..."
        : "Gõ V3 (phân từ II)..."
    : isSentence
      ? "Nghe và gõ câu..."
      : "Gõ từ tiếng Anh...";

  return createPortal(
    <div
      className="sheet-root quick-review-root"
      role="dialog"
      aria-modal="true"
      aria-label="Ôn tập nhanh dạng dây chuyền"
      data-day={todayLabel}
      data-current-word={current?.word ?? ""}
      data-irreg-stage={wIrreg ? irregStage + 1 : 0}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="quick-review-panel">
        <div className="quick-review-head">
          <div className="quick-review-meta">
            <strong className="quick-review-title">Ôn tập nhanh</strong>
            <span className="quick-review-counts">
              Xong {passedCount}/{totalCount} · Còn {queue.length}
              {requeuedCount > 0 ? ` · Đẩy lại ${requeuedCount}` : ""}
            </span>
          </div>
          <div className="quick-review-speeds" role="group" aria-label="Thời gian suy nghĩ trước khi gõ">
            {THINK_SECONDS_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                data-quick-sec={sec}
                className={`quick-sec-btn ${thinkSeconds === sec ? "is-on" : ""}`}
                aria-pressed={thinkSeconds === sec}
                onClick={() => handleSpeedChange(sec)}
              >
                {sec}s
              </button>
            ))}
          </div>
          <button
            type="button"
            className="icon-btn quick-review-close"
            onClick={onClose}
            aria-label="Đóng ôn tập nhanh"
            title="Đóng (Esc)"
          >
            <X size={19} />
          </button>
        </div>

        <div className="quick-progress-track" aria-hidden="true">
          <div className="quick-progress-fill" style={{ width: `${donePct}%` }} />
        </div>

        {!current ? (
          <div className="quick-review-done">
            <h2>Hoàn thành lượt ôn tập nhanh</h2>
            <p>
              Đã ôn xong {passedCount} thẻ ({requeuedCount} lượt đẩy xuống cuối dây chuyền).
            </p>
            <div className="quick-review-actions">
              <button type="button" className="btn btn-primary" onClick={handleRestart}>
                <RotateCcw size={16} /> Chạy lại lượt này
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Quay về Học và làm
              </button>
            </div>
          </div>
        ) : (
          <div className="quick-review-body">
            <div className="quick-timer-row">
              <div className={`quick-timer-bar ${hasTyped ? "is-typing" : remainingMs <= 1200 ? "is-urgent" : ""}`} aria-hidden="true">
                <div className="quick-timer-fill" style={{ width: hasTyped ? "100%" : `${pct}%` }} />
              </div>
              <span className="quick-timer-label" role="status">
                {timerLabel}
              </span>
            </div>

            <div className="quick-card">
              <div className="quick-card-art">
                <Illustration
                  src={atlas.img(current, "thumb")}
                  word={current.word}
                  topic={current.topic}
                  eager
                  veiled={hideArt && !cardDone && !revealed}
                />
              </div>

              <div className="quick-card-side">
                {(meaningCue || cardDone || revealed) && cueMeaning && (
                  <p className="quick-meaning">{cueMeaning}</p>
                )}
                {(cardDone || revealed) && current.ipa && (
                  <p className="quick-ipa ipa">{current.ipa}</p>
                )}

                {wIrreg && !cardDone && !revealed && (
                  <div className="tile-irreg-steps" aria-label="Tiến độ gõ động từ bất quy tắc V1 V2 V3">
                    {irregStage > 0 ? (
                      <button
                        type="button"
                        className="tile-irreg-step is-done is-clickable"
                        data-audio-kind="word"
                        aria-label={`Nghe lại V1 ${wIrreg.v1}`}
                        onClick={() => replayIrregChip(0)}
                      >
                        <Volume2 size={10} aria-hidden="true" /> V1 ✓ {wIrreg.v1}
                      </button>
                    ) : (
                      <span className="tile-irreg-step is-active">V1 · 1/3</span>
                    )}
                    {irregStage > 1 ? (
                      <button
                        type="button"
                        className="tile-irreg-step is-done is-clickable"
                        data-audio-kind="irreg-v2"
                        aria-label={`Nghe lại V2 ${wIrreg.v2}`}
                        onClick={() => replayIrregChip(1)}
                      >
                        <Volume2 size={10} aria-hidden="true" /> V2 ✓ {wIrreg.v2}
                      </button>
                    ) : (
                      <span className={`tile-irreg-step ${irregStage === 1 ? "is-active" : ""}`}>V2 · 2/3</span>
                    )}
                    <span className={`tile-irreg-step ${irregStage === 2 ? "is-active" : ""}`}>V3 · 3/3</span>
                  </div>
                )}

                {wIrreg && (cardDone || revealed) && (
                  <div className="tile-irreg-steps" aria-label="Phát âm động từ bất quy tắc V1 V2 V3">
                    <button
                      type="button"
                      className="tile-irreg-step is-done is-clickable"
                      data-audio-kind="word"
                      aria-label={`Nghe lại V1 ${wIrreg.v1}`}
                      onClick={() => replayIrregChip(0)}
                    >
                      <Volume2 size={10} aria-hidden="true" /> V1 {wIrreg.v1}
                    </button>
                    <button
                      type="button"
                      className="tile-irreg-step is-done is-clickable"
                      data-audio-kind="irreg-v2"
                      aria-label={`Nghe lại V2 ${wIrreg.v2}`}
                      onClick={() => replayIrregChip(1)}
                    >
                      <Volume2 size={10} aria-hidden="true" /> V2 {wIrreg.v2}
                    </button>
                    <button
                      type="button"
                      className="tile-irreg-step is-done is-clickable"
                      data-audio-kind="irreg-v3"
                      aria-label={`Nghe lại V3 ${wIrreg.v3}`}
                      onClick={() => replayIrregChip(2)}
                    >
                      <Volume2 size={10} aria-hidden="true" /> V3 {wIrreg.v3}
                    </button>
                  </div>
                )}

                <div
                  className={`quick-prompt ${revealed ? "is-answer" : ""}`}
                  lang="en"
                  onClick={() => inputRef.current?.focus({ preventScroll: true })}
                >
                  {cardDone || (revealed && wIrreg) ? (
                    <span className="quick-done-word">
                      {wIrreg ? `${wIrreg.v1} — ${wIrreg.v2} — ${wIrreg.v3}` : target}
                    </span>
                  ) : (
                    promptCells(promptTarget, typed, revealed).map((cell, idx) => (
                      <span key={idx} className={cell.cls}>
                        {cell.ch}
                      </span>
                    ))
                  )}
                </div>

                {errorText && (
                  <div className="quick-error" role="status">
                    {errorText}
                  </div>
                )}

                {cardDone && (
                  <HistoryCaptionReveal wordId={current.id} onToggleOpen={handleHistoryToggle} />
                )}

                <input
                  ref={inputRef}
                  type="text"
                  className="quick-input"
                  value={typed}
                  readOnly={cardDone || revealed}
                  onChange={(e) => handleInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (revealed || cardDone)) {
                      e.preventDefault();
                      handleRequeue();
                    }
                  }}
                  placeholder={inputPlaceholder}
                  autoFocus
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Ô nhập ôn tập nhanh"
                />
              </div>
            </div>

            <div className="quick-review-actions">
              <button type="button" className="btn btn-ghost" onClick={handleReplay}>
                <Volume2 size={16} /> Nghe lại
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setPaused((p) => !p)}
                disabled={cardDone}
              >
                {paused ? <Play size={16} /> : <Pause size={16} />}
                {paused ? "Tiếp tục" : "Tạm dừng"}
              </button>
              <button type="button" className="btn btn-ghost" onClick={handleReveal} disabled={cardDone || revealed}>
                Đáp án
              </button>
              <button type="button" className="btn btn-primary" onClick={handleRequeue}>
                <SkipForward size={16} /> {revealed || cardDone ? "Thẻ tiếp theo" : "Đẩy xuống cuối"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
