import { Pause, Play, RotateCcw, SkipForward, Volume2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Atlas, WordRef } from "../atlas/types";
import { play } from "../lib/audio";
import {
  advanceOnPass,
  requeueCurrent,
  shouldTriggerMilestone,
  stripLeadingPos,
  THINK_SECONDS_OPTIONS,
  type ThinkSeconds,
} from "../lib/quickReview";
import { cue } from "../lib/sound";
import { resolveStudyAudio, type StudyMode } from "../lib/studyAudio";
import { clean, firstMismatchChar, promptCells, same } from "../lib/typing";
import { CARD_STAGE_LABELS, type CardMemory } from "../store/cardMemory";
import { dayKey } from "../store/progressSync";
import { Illustration } from "./Illustration";

const MILESTONE_AUDIO_PATH = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/audio/bac-ho-10-chu.mp3`;

const MILESTONE_QUOTE = {
  text: "“Một ngày 10 chữ, mười ngày 100 chữ, một tháng là 300 chữ, một năm là… khá rồi đấy. Có chí thôi, làm được.”",
  src: "Bản ghi âm tư liệu — VTV (vtv.vn, 19/05/2020, mã 438996, 0:00–0:14)",
} as const;

function formatTimerLabel(
  cardDone: boolean,
  hasTyped: boolean,
  paused: boolean,
  revealed: boolean,
  remainingMs: number,
): string {
  if (cardDone) return "✓ Chuyển thẻ...";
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
  todayNewCount,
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
  todayNewCount: number;
}) {
  const [queue, setQueue] = useState<WordRef[]>(() => [...initialQueue]);
  const [passedCount, setPassedCount] = useState(0);
  const [requeuedCount, setRequeuedCount] = useState(0);
  const [typed, setTyped] = useState("");
  const [hasTyped, setHasTyped] = useState(false);
  const [paused, setPaused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [cardDone, setCardDone] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [remainingMs, setRemainingMs] = useState(() => thinkSeconds * 1000);
  const [milestone, setMilestone] = useState<number | null>(null);
  const [prevNewCount, setPrevNewCount] = useState(todayNewCount);

  if (todayNewCount !== prevNewCount) {
    setPrevNewCount(todayNewCount);
    if (shouldTriggerMilestone(prevNewCount, todayNewCount, 10)) {
      setMilestone(todayNewCount);
    }
  }

  const inputRef = useRef<HTMLInputElement>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const current = queue[0] ?? null;

  const isSentence = studyMode !== "word";
  const sentencePair = current ? sentences?.[current.id] : undefined;
  const sentenceEn = sentencePair?.[0] || "";
  const sentenceZh = sentencePair?.[1] || "";
  const target = current ? (isSentence ? sentenceEn || current.word : current.word) : "";
  const cueMeaning = useMemo(() => {
    if (!current) return "";
    if (isSentence) return sentenceZh || stripLeadingPos(current.zh);
    return stripLeadingPos(current.zh);
  }, [current, isSentence, sentenceZh]);

  const currentAudio = useMemo(() => {
    if (!current) return null;
    return resolveStudyAudio(atlas, studyMode, current, sentenceEn, accent);
  }, [atlas, studyMode, current, sentenceEn, accent]);

  const resetCardFields = (sec: ThinkSeconds = thinkSeconds) => {
    setTyped("");
    setHasTyped(false);
    setRevealed(false);
    setCardDone(false);
    setErrorText(null);
    setRemainingMs(sec * 1000);
  };

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current);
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

  useEffect(() => {
    if (milestone !== null && !hideAudio) {
      void play(MILESTONE_AUDIO_PATH, MILESTONE_QUOTE.text, "uk");
    }
  }, [milestone, hideAudio]);

  // External audio + focus side effects only when front card changes
  useEffect(() => {
    if (!current) return;
    if (!hideAudio && currentAudio) {
      void play(currentAudio.url, currentAudio.text, currentAudio.accent);
    }
    const raf = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, [current?.id, hideAudio, currentAudio]);

  const handleRequeue = () => {
    if (!current || cardDone) return;
    setRequeuedCount((c) => c + 1);
    setQueue((q) => requeueCurrent(q));
    resetCardFields();
    inputRef.current?.focus({ preventScroll: true });
  };

  // Think-time countdown runs strictly BEFORE the first keystroke so long words are never cut off mid-typing.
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
      setRequeuedCount((c) => c + 1);
      setQueue((q) => requeueCurrent(q));
      setTyped("");
      setHasTyped(false);
      setRevealed(false);
      setCardDone(false);
      setErrorText(null);
      setRemainingMs(thinkSeconds * 1000);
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
    if (currentAudio) void play(currentAudio.url, currentAudio.text, currentAudio.accent);
  };

  const handleReplay = () => {
    if (!currentAudio) return;
    void play(currentAudio.url, currentAudio.text, currentAudio.accent);
    inputRef.current?.focus({ preventScroll: true });
  };

  const handleInputChange = (next: string) => {
    if (!current || cardDone || revealed) return;
    if (!hasTyped && next.length > 0) setHasTyped(true);

    const normNext = clean(next);
    const normTarget = clean(target);
    if (normNext.length >= normTarget.length && same(next.trimEnd(), target)) {
      setTyped(next);
      setCardDone(true);
      setErrorText(null);
      setPassedCount((c) => c + 1);
      onPassCard(current.id);
      if (!hideAudio) {
        void cue("correct");
        if (currentAudio) void play(currentAudio.url, currentAudio.text, currentAudio.accent);
      }
      if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = window.setTimeout(() => {
        setQueue((q) => advanceOnPass(q));
        resetCardFields();
        advanceTimerRef.current = null;
      }, 650);
      return;
    }

    const mismatch = firstMismatchChar(next, target);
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
  const timerLabel = formatTimerLabel(cardDone, hasTyped, paused, revealed, remainingMs);

  return createPortal(
    <div
      className="sheet-root quick-review-root"
      role="dialog"
      aria-modal="true"
      aria-label="Ôn tập nhanh dạng dây chuyền"
      data-day={todayLabel}
      data-current-word={current?.word ?? ""}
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

        {milestone !== null && (
          <div className="quick-milestone" role="status">
            <div className="quick-milestone-head">
              <strong>Mốc {milestone} từ mới hôm nay</strong>
              <div className="quick-milestone-actions">
                <button
                  type="button"
                  className="quick-link-btn"
                  onClick={() => void play(MILESTONE_AUDIO_PATH, MILESTONE_QUOTE.text, "uk")}
                >
                  Nghe lại
                </button>
                <button type="button" className="quick-link-btn" onClick={() => setMilestone(null)}>
                  Ẩn
                </button>
              </div>
            </div>
            <blockquote className="quick-milestone-quote">{MILESTONE_QUOTE.text}</blockquote>
            <p className="quick-milestone-src">{MILESTONE_QUOTE.src}</p>
          </div>
        )}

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

                <div
                  className={`quick-prompt ${revealed ? "is-answer" : ""}`}
                  lang="en"
                  onClick={() => inputRef.current?.focus({ preventScroll: true })}
                >
                  {cardDone ? (
                    <span className="quick-done-word">{target}</span>
                  ) : (
                    promptCells(target, typed, revealed).map((cell, idx) => (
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

                <input
                  ref={inputRef}
                  type="text"
                  className="quick-input"
                  value={typed}
                  readOnly={cardDone || revealed}
                  onChange={(e) => handleInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && revealed) {
                      e.preventDefault();
                      handleRequeue();
                    }
                  }}
                  placeholder={isSentence ? "Nghe và gõ câu..." : "Gõ từ tiếng Anh..."}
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
              <button type="button" className="btn btn-primary" onClick={handleRequeue} disabled={cardDone}>
                <SkipForward size={16} /> {revealed ? "Thẻ tiếp theo" : "Đẩy xuống cuối"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
