import { ArrowRightLeft, BookMarked, BookOpen, Coffee, Eye, EyeOff, GraduationCap, Grid3x3, Image as ImageIcon, ImageOff, List, Search, Shuffle, Volume2, VolumeX, X, Zap } from "lucide-react";
import { clean, firstMismatchChar, promptCells, same, typingDelta } from "../lib/typing";
import { buildQuickReviewQueue, sanitizeThinkSeconds, shouldTriggerMilestone, THINK_SECONDS_OPTIONS, type ThinkSeconds } from "../lib/quickReview";
import { cue } from "../lib/sound";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAtlas } from "../atlas/context";
import type { Atlas, WordRef } from "../atlas/types";
import { play } from "../lib/audio";
import { resolveStudyAudio, resolveVerbFormAudio, verbSpokenText, type StudyMode, type VerbStage } from "../lib/studyAudio";
import {
  buildGrammarQuiz,
  classifyDailyGrammar,
  drawBalancedGrammarSentence,
  GRAMMAR_CATEGORIES,
  groupSentencesByGrammar,
  sanitizeGrammarDeck,
  type GrammarCategoryId,
  type GrammarDeckState,
  type GrammarSentenceItem,
} from "../lib/grammar";
import { morphFrom } from "../lib/motion";
import { matchesVerbForm, primaryVerbForm, verbFormCandidates } from "../lib/irregularVerbs";
import { ALL_POS_HINT, POS_DESCRIPTIONS, buildPosQuiz, lookupCardIrregularVerb, primaryPosCode, wordHasPos, wordMatchesPosFilter, POS_FILTERS } from "../lib/pos";
import { go, openWord, type Route } from "../lib/router";
import { hashSeed, shuffle, splitHighlight } from "../lib/text";
import { useMountEffect } from "../lib/useMountEffect";
import {
  CARD_STAGE_LABELS,
  CARD_STAGE_SHORT,
  type CardMemory,
  cardBarLevel,
  clampStage,
  formatCardStageBadge,
  isCardHidden,
  requiresGrammarOnReview,
} from "../store/cardMemory";
import { missAtlasCard, passAtlasCard, setAtlasCardStage, store, useStore } from "../store/store";
import { dayKey } from "../store/progressSync";
import { AtlasTour } from "../ui/AtlasTour";
import { GrammarReference } from "../ui/GrammarReference";
import { Illustration } from "../ui/Illustration";
import { IrregularVerbsView } from "../ui/IrregularVerbs";
import { searchAtlas } from "../ui/Palette";
import { HistoryCaptionReveal } from "../ui/HistoryCaptionReveal";
import { MilestoneBanner, playMilestoneAudio } from "../ui/MilestoneBanner";
import { QuickReview } from "../ui/QuickReview";
import { Speak } from "../ui/Speak";
import { toast } from "../ui/Toast";

type StudyWay = "all" | "visual" | "audio" | "meaning";
const STUDY_WAYS: readonly [StudyWay, string, string][] = [
  ["all", "Mặc định", "Hiện hình & bật âm thanh, ẩn chữ để tự nhớ và gõ"],
  ["visual", "Nhìn hình để nhớ", "Chỉ hiện hình minh họa; ẩn chữ, nghĩa và tắt âm tự động"],
  ["audio", "Nghe để nhớ", "Chỉ mở âm thanh; che tranh, ẩn chữ và nghĩa"],
  ["meaning", "Nhìn nghĩa để nhớ", "Chỉ hiện nghĩa tiếng Việt; che tranh, tắt âm tự động và ẩn chữ tiếng Anh"],
];

type View = "grid" | "list";
function readView(): View {
  try {
    const v = localStorage.getItem("word-atlas:view");
    return v === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}


type AtlasSection = "vocab" | "grammar" | "irregular";

function resolveAtlasSection(view: string | undefined): AtlasSection {
  if (view === "grammar") return "grammar";
  if (view === "irregular") return "irregular";
  return "vocab";
}

function atlasHeadCopy(
  section: AtlasSection,
  studyMode: StudyMode,
  atlas: Atlas,
): { title: string; lede: string } {
  if (section === "grammar") {
    return {
      title: "17 Mẫu Ngữ pháp Cốt lõi",
      lede: "Công thức câu, ngữ cảnh sử dụng và ví dụ đời sống có âm thanh bản xứ — luyện nhận diện ngữ pháp ngay trên từng thẻ từ vựng.",
    };
  }
  if (section === "irregular") {
    return {
      title: "Động từ Bất quy tắc (V1–V2–V3)",
      lede: "156 động từ bất quy tắc thông dụng & IELTS kèm phát âm UK/US, phân nhóm quy luật và chế độ tự kiểm tra V2–V3.",
    };
  }
  if (studyMode === "daily") {
    return {
      title: "Câu giao tiếp hàng ngày",
      lede: `${atlas.count.toLocaleString()} câu đời sống có âm thanh bản xứ, lọc ngữ pháp và luyện gõ ẩn chữ.`,
    };
  }
  if (studyMode === "ielts") {
    return {
      title: "Ngữ cảnh học thuật IELTS",
      lede: `${atlas.count.toLocaleString()} câu ngữ cảnh IELTS nâng cao kèm phát âm và đối chiếu từ khóa.`,
    };
  }
  return {
    title: `Học và làm · ${atlas.count.toLocaleString()} từ IELTS`,
    lede: `${atlas.examples.toLocaleString()} câu ví dụ, phát âm Anh/Mỹ, phiên âm IPA và ${atlas.topics.length} chủ đề.`,
  };
}
const sentencesCache: Record<string, Record<string, [string, string]>> = {};

function useSentences(mode: StudyMode) {
  const [fetched, setFetched] = useState<{
    mode: "daily" | "ielts";
    data: Record<string, [string, string]>;
  } | null>(null);

  useEffect(() => {
    if (mode === "word" || sentencesCache[mode]) return;
    const targetMode = mode;
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    const file = targetMode === "daily" ? "sentences-daily.json" : "sentences-ielts.json";
    let active = true;
    fetch(`${base}/atlas/${file}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<Record<string, [string, string]>>;
      })
      .then((json) => {
        sentencesCache[targetMode] = json;
        if (active) setFetched({ mode: targetMode, data: json });
      })
      .catch((err) => {
        console.error(`Không thể tải ${file}:`, err);
      });
    return () => {
      active = false;
    };
  }, [mode]);

  if (mode === "word") return null;
  if (sentencesCache[mode]) return sentencesCache[mode];
  return fetched && fetched.mode === mode ? fetched.data : null;
}

function highlightHeadword(sentence: string, word: string): React.ReactNode {
  if (!sentence) return "";
  const parts = splitHighlight(sentence, word);
  if (!parts) return sentence;
  return (
    <>
      {parts[0]}
      <mark className="mark-needle">{parts[1]}</mark>
      {parts[2]}
    </>
  );
}

function studyActionLabel(mem: CardMemory | undefined): "Học" | "Ôn tập" {
  return cardBarLevel(mem) > 0 ? "Ôn tập" : "Học";
}

/**
 * Keep the position the learner is filling inside the visible part of the prompt box.
 *
 * A daily/IELTS sentence is up to ~80 characters, which is three or four lines in a 214 px
 * card - more than the card has room for. Without this, the prompt is simply cut off and the
 * learner loses sight of the character they are typing. The box scrolls by itself; the page
 * never moves.
 */
function followCaret(box: HTMLElement | null) {
  if (!box) return;
  const caret =
    box.querySelector<HTMLElement>("span.is-caret") ||
    (box.lastElementChild as HTMLElement | null);
  if (!caret) return;
  if (box.scrollHeight > box.clientHeight + 1) {
    const top = caret.offsetTop;
    const bottom = top + caret.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  } else if (box.scrollWidth > box.clientWidth + 1) {
    const left = caret.offsetLeft;
    const right = left + caret.offsetWidth;
    if (left < box.scrollLeft) box.scrollLeft = left;
    else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth;
  }
}

export function AtlasPage({
  route,
}: {
  route: Extract<Route, { page: "atlas" }>;
}) {
  const atlas = useAtlas();
  const cards = useStore((s) => s.progress.cards);
  const atlasMemory = useStore((s) => s.progress.atlasMemory);
  const todayNewCount = useStore((s) => s.progress.days[dayKey()]?.n ?? 0);
  const [milestone, setMilestone] = useState<number | null>(null);
  const [prevNewCount, setPrevNewCount] = useState(todayNewCount);
  if (todayNewCount !== prevNewCount) {
    setPrevNewCount(todayNewCount);
    if (shouldTriggerMilestone(prevNewCount, todayNewCount, 10)) {
      setMilestone(todayNewCount);
    }
  }
  const accent = useStore((s) => s.settings.accent);
  const [q, setQ] = useState(route.q ?? "");
  const [dueOnly, setDueOnly] = useState(false);
  const [hideCompleted, setHideCompleted] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [keepAliveIds, setKeepAliveIds] = useState<string[]>([]);
  const [view, setViewState] = useState<View>(() =>
    route.view === "list" || route.view === "grid"
      ? route.view
      : readView(),
  );
  // Follow the URL when a link switches views while this page is already open.
  const [prevRouteView, setPrevRouteView] = useState(route.view);
  if (route.view !== prevRouteView) {
    setPrevRouteView(route.view);
    if (route.view === "grid" || route.view === "list") setViewState(route.view);
  }
  const [prevRouteQ, setPrevRouteQ] = useState(route.q);
  if (route.q !== prevRouteQ) {
    setPrevRouteQ(route.q);
    setQ(route.q ?? "");
  }

  useMountEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  });

  // Flashcard mode: Hide words and definitions by default
  const [hideWords, setHideWords] = useState(true);
  // Meaning-only recall cue ("Nhìn nghĩa để nhớ"): shows Vietnamese meaning while masking English word, picture, and auto audio.
  const [meaningCue, setMeaningCue] = useState(false);
  // Picture-free and audio-free drilling, remembered per device.
  const hideArt = useStore((s) => s.settings.hideArt);
  const hideAudio = useStore((s) => s.settings.hideAudio);

  // Auto-play Uncle Ho's archival 10-word milestone clip after the 10th word finishes pronouncing.
  useEffect(() => {
    if (milestone === null || hideAudio) return;
    const t = window.setTimeout(() => {
      void playMilestoneAudio();
    }, 700);
    return () => window.clearTimeout(t);
  }, [milestone, hideAudio]);

  const activeStudyWay: StudyWay | null =
    hideWords && !hideArt && !hideAudio && !meaningCue
      ? "all"
      : hideWords && !hideArt && hideAudio && !meaningCue
        ? "visual"
        : hideWords && hideArt && !hideAudio && !meaningCue
          ? "audio"
          : hideWords && hideArt && hideAudio && meaningCue
            ? "meaning"
            : null;

  const selectStudyWay = (way: StudyWay) => {
    if (way === "all") {
      setHideWords(true);
      setMeaningCue(false);
      store.settings({ hideArt: false, hideAudio: false });
    } else if (way === "visual") {
      setHideWords(true);
      setMeaningCue(false);
      store.settings({ hideArt: false, hideAudio: true });
    } else if (way === "audio") {
      setHideWords(true);
      setMeaningCue(false);
      store.settings({ hideArt: true, hideAudio: false });
    } else {
      setHideWords(true);
      setMeaningCue(true);
      store.settings({ hideArt: true, hideAudio: true });
    }
  };

  // Random mode: Shuffled by default and re-shuffled whenever switching topic, POS, or level
  const [isShuffled, setIsShuffled] = useState(true);
  const [shuffleSeed, setShuffleSeed] = useState(() => Math.floor(Math.random() * 2 ** 31));

  const topic = route.topic;
  const level = route.level;
  const pos = route.pos;
  const grammar = route.grammar;
  const [tourOpen, setTourOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickSeconds, setQuickSeconds] = useState<ThinkSeconds>(() => {
    try {
      return sanitizeThinkSeconds(localStorage.getItem("word-atlas:quick-sec"));
    } catch {
      return 5;
    }
  });
  const [quickQueue, setQuickQueue] = useState<WordRef[]>([]);
  const updateQuickSeconds = (sec: ThinkSeconds) => {
    setQuickSeconds(sec);
    try {
      localStorage.setItem("word-atlas:quick-sec", String(sec));
    } catch {
      /* optional */
    }
  };
  const openQuickReview = () => {
    if (studyMode !== "word" && !sentences) {
      toast("Đang tải câu mẫu, vui lòng chờ giây lát...", "info");
      return;
    }
    const nextQueue = buildQuickReviewQueue(list, atlasMemory, Date.now());
    if (nextQueue.length === 0) {
      toast("Chưa có thẻ phù hợp để ôn tập nhanh.", "info");
      return;
    }
    setQuickQueue(nextQueue);
    setQuickOpen(true);
  };
  const atlasSection = resolveAtlasSection(route.view);
  const studyMode: StudyMode =
    route.mode === "ielts" && !grammar
      ? "ielts"
      : route.mode === "daily" || grammar
        ? "daily"
        : "word";
  const sentences = useSentences(atlasSection === "vocab" ? studyMode : "word");
  const dailySentences = useSentences(atlasSection === "vocab" && studyMode !== "daily" ? "daily" : "word");
  const activeDailySentences = studyMode === "daily" ? sentences : dailySentences;
  const groupedDailySentences = useMemo(
    () => (activeDailySentences ? groupSentencesByGrammar(activeDailySentences) : null),
    [activeDailySentences],
  );
  const dailyGrammarIndex = useMemo(() => {
    if (!sentences || studyMode !== "daily") return null;
    const map = new Map<string, string>();
    for (const [id, pair] of Object.entries(sentences)) {
      if (pair?.[0]) map.set(id, classifyDailyGrammar(pair[0]).id);
    }
    return map;
  }, [sentences, studyMode]);

  const setView = (v: View) => {
    setViewState(v);
    go(
      {
        page: "atlas",
        topic: route.topic,
        level: route.level,
        pos: route.pos,
        grammar: route.grammar,
        q: route.q,
        mode: studyMode === "word" ? undefined : studyMode,
        view: v === "grid" ? undefined : v,
      },
      null,
      true,
    );
  };


  // Multi-level selection with cascading lower levels
  const selectedLevels = useMemo(() => {
    if (!level) return [];
    return level.split(",").filter((l) => atlas.cefr.includes(l));
  }, [level, atlas.cefr]);

  const handleLevelClick = (l: string) => {
    const idx = atlas.cefr.indexOf(l);
    if (idx < 0) return;
    const isCurrentlySelected = selectedLevels.includes(l);
    let newLevels: string[];
    if (selectedLevels.length === 0) {
      // Khi chưa chọn gì: bấm cấp nào thì tự động chọn từ A1 đến cấp đó
      newLevels = atlas.cefr.slice(0, idx + 1);
    } else if (isCurrentlySelected) {
      // Khi đang chọn: cho phép nhấp tắt riêng cấp độ này
      newLevels = selectedLevels.filter((x) => x !== l);
    } else {
      // Chưa chọn cấp này: nếu chọn cấp cao hơn mức cao nhất hiện tại, mở rộng từ A1 đến cấp đó
      const maxCurrentIdx = Math.max(...selectedLevels.map((x) => atlas.cefr.indexOf(x)));
      if (idx > maxCurrentIdx) {
        newLevels = Array.from(new Set([...selectedLevels, ...atlas.cefr.slice(0, idx + 1)]));
      } else {
        newLevels = [...selectedLevels, l];
      }
    }
    newLevels.sort((a, b) => atlas.cefr.indexOf(a) - atlas.cefr.indexOf(b));
    if (newLevels.length === 0 || newLevels.length === atlas.cefr.length) {
      setFilter({ level: undefined });
    } else {
      setFilter({ level: newLevels.join(",") });
    }
  };

  const filterSeed = useMemo(
    () => hashSeed(`${topic ?? ""}|${level ?? ""}|${pos ?? ""}|${grammar ?? ""}`),
    [topic, level, pos, grammar],
  );

  const handleShuffle = () => {
    setIsShuffled(true);
    setShuffleSeed(Math.floor(Math.random() * 2 ** 31));
  };

  useEffect(() => {
    try {
      localStorage.setItem("word-atlas:view", view);
    } catch {
      /* optional */
    }
  }, [view]);

  const { list, completedCount, dueCount } = useMemo(() => {
    const keepSet = new Set(keepAliveIds);
    const ti = topic ? atlas.topics.findIndex((t) => t[0] === topic) : -1;
    const base = q.trim() ? searchAtlas(atlas, q, 5000) : atlas.words;
    let completed = 0;
    let due = 0;
    const visibleItems: WordRef[] = [];

    for (const w of base) {
      if (ti >= 0 && w.topic !== ti) continue;
      if (selectedLevels.length > 0 && !selectedLevels.includes(atlas.cefr[w.cefr])) continue;
      if (pos && !wordMatchesPosFilter(w, pos)) continue;
      if (grammar) {
        if (!dailyGrammarIndex) continue;
        if (dailyGrammarIndex.get(w.id) !== grammar) continue;
      }

      const mem = atlasMemory[w.id];
      if (mem) {
        if (mem.due <= now) due += 1;
        else completed += 1;
      }
      if (dueOnly) {
        if (keepSet.has(w.id) || (!!mem && mem.due <= now)) visibleItems.push(w);
        continue;
      }
      if (hideCompleted && !keepSet.has(w.id) && isCardHidden(mem, now)) continue;
      visibleItems.push(w);
    }

    const effectiveSeed = (shuffleSeed ^ filterSeed) >>> 0;
    const ordered = isShuffled && !q.trim() ? shuffle(visibleItems, effectiveSeed) : visibleItems;
    return { list: ordered, completedCount: completed, dueCount: due };
  }, [atlas, q, topic, selectedLevels, pos, grammar, dailyGrammarIndex, atlasMemory, keepAliveIds, dueOnly, hideCompleted, now, isShuffled, shuffleSeed, filterSeed]);

  const keepCardOpen = (id: string) => {
    setKeepAliveIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const dismissCardOpen = (id: string) => {
    setKeepAliveIds((prev) => prev.filter((x) => x !== id));
    setNow(Date.now());
  };

  const handlePassCard = (id: string, customPace?: number) => {
    keepCardOpen(id);
    const next = passAtlasCard(id, customPace);
    setNow(Date.now());
    return next;
  };

  const handleMissCard = (id: string) => {
    if (hideCompleted) keepCardOpen(id);
    const res = missAtlasCard(id);
    setNow(Date.now());
    if (res.demoted) {
      toast(`Sai quá 3 lần — lùi về mốc ${CARD_STAGE_LABELS[res.memory.stage]}`, "warn");
    }
    return res;
  };

  const handleSetCardStage = (id: string, level: number) => {
    const next = setAtlasCardStage(id, level);
    setNow(Date.now());
    return next;
  };

  const setFilter = (patch: Partial<Extract<Route, { page: "atlas" }>>) =>
    go({ page: "atlas", topic, level, pos, grammar, q: route.q, view: route.view, mode: studyMode === "word" ? undefined : studyMode, ...patch }, null, true);

  const handleSelectWord = (id: string, illoEl: HTMLElement | null) => {
    if (illoEl) {
      morphFrom(illoEl, () => openWord(id));
    } else {
      openWord(id);
    }
  };

  const headCopy = atlasHeadCopy(atlasSection, studyMode, atlas);
  const activeVocabTab = atlasSection === "vocab" ? studyMode : null;
  const vocabViewParam = view === "list" ? "list" : undefined;

  let contentBody: React.ReactNode;
  if (atlasSection === "grammar") {
    contentBody = <GrammarReference />;
  } else if (atlasSection === "irregular") {
    contentBody = <IrregularVerbsView />;
  } else if (list.length === 0) {
    contentBody = (
      <div className="empty">
        <BookOpen size={28} strokeWidth={1.6} aria-hidden="true" />
        <p>Chưa tìm thấy từ phù hợp với bộ lọc hiện tại. Hãy thử đổi từ khóa hoặc xóa bớt điều kiện lọc.</p>
      </div>
    );
  } else if (view === "grid") {
    contentBody = (
      <VirtualGrid
        items={list}
        cards={cards}
        atlasMemory={atlasMemory}
        now={now}
        hideWords={hideWords}
        hideArt={hideArt}
        hideAudio={hideAudio}
        meaningCue={meaningCue}
        studyMode={studyMode}
        sentences={sentences}
        groupedDailySentences={groupedDailySentences}
        onSelectWord={handleSelectWord}
        onKeepCard={keepCardOpen}
        onDismissCard={dismissCardOpen}
        onPassCard={handlePassCard}
        onMissCard={handleMissCard}
        onSetStage={handleSetCardStage}
      />
    );
  } else {
    contentBody = (
      <VirtualList
        items={list}
        cards={cards}
        atlasMemory={atlasMemory}
        now={now}
        hideWords={hideWords}
        hideArt={hideArt}
        hideAudio={hideAudio}
        meaningCue={meaningCue}
        studyMode={studyMode}
        sentences={sentences}
        groupedDailySentences={groupedDailySentences}
        onSelectWord={(id) => handleSelectWord(id, null)}
        onKeepCard={keepCardOpen}
        onDismissCard={dismissCardOpen}
        onPassCard={handlePassCard}
        onMissCard={handleMissCard}
        onSetStage={handleSetCardStage}
      />
    );
  }

  return (
    <div className="page atlas">
      <header className="atlas-head">
        <div>
          <h1 className="display">{headCopy.title}</h1>
          <p className="lede">{headCopy.lede}</p>
        </div>
        <div className="atlas-head-actions">
          {atlasSection === "vocab" && (
            <label className="search" data-tour="atlas-search">
              <Search size={19} />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Tìm kiếm từ tiếng Anh..."
                spellCheck={false}
                autoComplete="off"
              />
              {q && (
                <button
                  className="icon-btn"
                  onClick={() => setQ("")}
                  aria-label="Xóa tìm kiếm"
                >
                  <X size={16} />
                </button>
              )}
            </label>
          )}
        </div>
      </header>


      <div className="study-mode-tabs" role="tablist" aria-label="Chế độ học trong Học và làm" data-tour="atlas-modes">
        <button
          type="button"
          className={`study-mode-tab ${activeVocabTab === "word" ? "is-active" : ""}`}
          onClick={() => setFilter({ mode: undefined, grammar: undefined, view: vocabViewParam })}
          role="tab"
          aria-selected={activeVocabTab === "word"}
        >
          <BookOpen size={16} />
          <span>Từ vựng ({atlas.count.toLocaleString()})</span>
        </button>
        <button
          type="button"
          className={`study-mode-tab ${activeVocabTab === "daily" ? "is-active" : ""}`}
          onClick={() => setFilter({ mode: "daily", view: vocabViewParam })}
          role="tab"
          aria-selected={activeVocabTab === "daily"}
        >
          <Coffee size={16} />
          <span>Câu Hàng ngày ({atlas.count.toLocaleString()})</span>
        </button>
        <button
          type="button"
          className={`study-mode-tab ${activeVocabTab === "ielts" ? "is-active" : ""}`}
          onClick={() => setFilter({ mode: "ielts", grammar: undefined, view: vocabViewParam })}
          role="tab"
          aria-selected={activeVocabTab === "ielts"}
        >
          <GraduationCap size={16} />
          <span>Ngữ cảnh IELTS ({atlas.count.toLocaleString()})</span>
        </button>
        <button
          type="button"
          className={`study-mode-tab ${atlasSection === "grammar" ? "is-active" : ""}`}
          onClick={() => go({ page: "atlas", view: "grammar" }, null, true)}
          role="tab"
          aria-selected={atlasSection === "grammar"}
        >
          <BookMarked size={16} />
          <span>17 Mẫu Ngữ pháp</span>
        </button>
        <button
          type="button"
          className={`study-mode-tab ${atlasSection === "irregular" ? "is-active" : ""}`}
          onClick={() => go({ page: "atlas", view: "irregular" }, null, true)}
          role="tab"
          aria-selected={atlasSection === "irregular"}
        >
          <ArrowRightLeft size={16} />
          <span>Bất quy tắc V1–V2–V3</span>
        </button>
      </div>

      {atlasSection === "vocab" && (
        <div className="filters" data-tour="atlas-filters">
          <div className="chips chips-scroll" role="group" aria-label="Độ khó">
            <button
              className={`chip-btn ${selectedLevels.length === 0 || selectedLevels.length === atlas.cefr.length ? "is-on" : ""}`}
              onClick={() => setFilter({ level: undefined })}
            >
              Tất cả độ khó
            </button>
            {atlas.cefr.map((l) => (
              <button
                key={l}
                className={`chip-btn lv lv-${l} ${selectedLevels.includes(l) ? "is-on" : ""}`}
                onClick={() => handleLevelClick(l)}
                title={`Độ khó ${l} (Bấm để bật/tắt hoặc chọn từ A1 đến ${l})`}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="chips chips-scroll" role="group" aria-label="Chủ đề">
            <button
              className={`chip-btn ${!topic ? "is-on" : ""}`}
              onClick={() => setFilter({ topic: undefined })}
            >
              Tất cả chủ đề
            </button>
            {atlas.topics.map(([k, name]) => (
              <button
                key={k}
                className={`chip-btn ${topic === k ? "is-on" : ""}`}
                onClick={() =>
                  setFilter({ topic: topic === k ? undefined : k })
                }
              >
                {name}
              </button>
            ))}
          </div>
          <div className="chips chips-scroll" role="group" aria-label="Từ loại">
            <button
              className={`chip-btn ${!pos ? "is-on" : ""}`}
              onClick={() => setFilter({ pos: undefined })}
              title={ALL_POS_HINT}
            >
              Tất cả từ loại
            </button>
            {POS_FILTERS.map(([code, label]) => (
              <button
                key={code}
                className={`chip-btn ${pos === code ? "is-on" : ""}`}
                onClick={() => setFilter({ pos: pos === code ? undefined : code })}
                title={POS_DESCRIPTIONS[code]}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="chips chips-scroll" role="group" aria-label="Ngữ pháp">
            <button
              className={`chip-btn ${!grammar ? "is-on" : ""}`}
              onClick={() => setFilter({ grammar: undefined })}
            >
              Tất cả ngữ pháp
            </button>
            {GRAMMAR_CATEGORIES.map((c) => (
              <button
                key={c.id}
                className={`chip-btn ${grammar === c.id ? "is-on" : ""}`}
                onClick={() =>
                  setFilter({
                    mode: "daily",
                    grammar: grammar === c.id ? undefined : c.id,
                  })
                }
                title={c.hint}
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="filters-row" data-tour="atlas-toolbar">
            <div className="segmented atlas-study-way" role="group" aria-label="Cách học">
              {STUDY_WAYS.map(([k, label, title]) => (
                <button
                  key={k}
                  type="button"
                  className={activeStudyWay === k ? "is-on" : ""}
                  onClick={() => selectStudyWay(k)}
                  aria-pressed={activeStudyWay === k}
                  title={title}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="atlas-quick-group" role="group" aria-label="Ôn tập nhanh dạng dây chuyền">
              <button
                type="button"
                className="btn-quick-review"
                onClick={openQuickReview}
                disabled={list.length === 0}
                title="Mở hàng đợi tự chạy: hết thời gian chưa gõ sẽ tự đẩy thẻ xuống cuối (không phạt mốc nhớ)"
              >
                <Zap size={14} aria-hidden="true" />
                <span>Ôn tập nhanh</span>
              </button>
              <div className="quick-speed-inline" role="group" aria-label="Thời gian nghĩ">
                {THINK_SECONDS_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={quickSeconds === sec ? "is-on" : ""}
                    aria-pressed={quickSeconds === sec}
                    onClick={() => updateQuickSeconds(sec)}
                    title={`Nghĩ tối đa ${sec} giây trước khi gõ ký tự đầu tiên`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>
            <span className="result-count">
              {grammar && !dailyGrammarIndex
                ? "Đang lọc ngữ pháp..."
                : `${list.length.toLocaleString()} kết quả`}
            </span>
            {(completedCount > 0 || dueCount > 0 || dueOnly || hideCompleted) && (
              <div className="atlas-mem-controls">
                {(dueCount > 0 || dueOnly) && (
                  <button
                    type="button"
                    className={`chip-btn ${dueOnly ? "is-on" : ""}`}
                    onClick={() => setDueOnly((v) => !v)}
                    aria-pressed={dueOnly}
                  >
                    Đến hạn ôn ({dueCount})
                  </button>
                )}
                {(completedCount > 0 || hideCompleted) && (
                  <button
                    type="button"
                    className={`chip-btn ${hideCompleted ? "is-on" : ""}`}
                    onClick={() => setHideCompleted((v) => !v)}
                    aria-pressed={hideCompleted}
                    title="Mặc định thẻ đã xong sẽ mờ đi ngay tại chỗ; bật nếu muốn ẩn bớt"
                  >
                    {hideCompleted ? <Eye size={13} /> : <EyeOff size={13} />}{" "}
                    {hideCompleted
                      ? `Đang ẩn ${completedCount} thẻ xong`
                      : `Ẩn thẻ đã xong (${completedCount})`}
                  </button>
                )}
              </div>
            )}

            <div
              className="segmented segmented-icons"
              role="group"
              aria-label="Công cụ học tập"
            >
              <button
                type="button"
                className={isShuffled ? "is-on" : ""}
                onClick={handleShuffle}
                aria-label="Xáo trộn ngẫu nhiên"
                title="Xáo trộn ngẫu nhiên (Nhấp để đổi thứ tự mới)"
              >
                <Shuffle size={17} />
              </button>
              <button
                type="button"
                className={hideWords ? "is-on" : ""}
                onClick={() =>
                  setHideWords((h) => {
                    if (h) setMeaningCue(false);
                    return !h;
                  })
                }
                aria-label={hideWords ? "Hiện từ và nghĩa" : "Ẩn từ và nghĩa (Đoán qua tranh)"}
                title={hideWords ? "Đang ẩn từ & nghĩa (Nhấp để hiện)" : "Ẩn từ & nghĩa (Nhấp để ẩn)"}
              >
                {hideWords ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
              <button
                type="button"
                className={hideArt ? "is-on" : ""}
                onClick={() => store.settings({ hideArt: !hideArt })}
                aria-pressed={hideArt}
                aria-label={hideArt ? "Hiện hình minh họa" : "Ẩn hình minh họa (Nhớ từ không có tranh)"}
                title={
                  hideArt
                    ? "Đang che hình minh họa (Nhấp để hiện lại)"
                    : "Ẩn hình minh họa — chạm vào chỗ trống để xem tranh trong 1 giây"
                }
              >
                {hideArt ? <ImageOff size={17} /> : <ImageIcon size={17} />}
              </button>
              <button
                type="button"
                className={hideAudio ? "is-on" : ""}
                onClick={() => store.settings({ hideAudio: !hideAudio })}
                aria-pressed={hideAudio}
                aria-label={hideAudio ? "Bật âm thanh tự động" : "Tắt âm thanh tự động (Nhớ từ không cần nghe)"}
                title={
                  hideAudio
                    ? "Đang tắt âm thanh tự động (Nhấp để bật lại)"
                    : "Tắt âm thanh tự động — bấm loa trên thẻ khi cần nghe hé lộ"
                }
              >
                {hideAudio ? <VolumeX size={17} /> : <Volume2 size={17} />}
              </button>
            </div>

            <div
              className="segmented segmented-icons"
              role="group"
              aria-label="Chế độ xem"
            >
              <button
                className={view === "grid" ? "is-on" : ""}
                onClick={() => setView("grid")}
                aria-label="Dạng lưới ảnh"
                aria-pressed={view === "grid"}
              >
                <Grid3x3 size={17} />
              </button>
              <button
                className={view === "list" ? "is-on" : ""}
                onClick={() => setView("list")}
                aria-label="Dạng danh sách"
                aria-pressed={view === "list"}
              >
                <List size={17} />
              </button>
            </div>
          </div>
        </div>
      )}

      {!quickOpen && milestone !== null && (
        <div className="atlas-milestone-wrap">
          <MilestoneBanner milestone={milestone} onDismiss={() => setMilestone(null)} />
        </div>
      )}

      <div className="wb-shell">
        <div className="wb-main" data-tour="atlas-grid">{contentBody}</div>
      </div>
      {createPortal(
        <button
          type="button"
          className="atlas-tour-fab"
          onClick={() => setTourOpen(true)}
          aria-label="Hướng dẫn dùng Học và làm"
          title="Hướng dẫn từng bước trong Học và làm"
        >
          <span aria-hidden="true">?</span>
        </button>,
        document.body,
      )}
      {tourOpen && <AtlasTour onClose={() => setTourOpen(false)} />}
      {quickOpen && (
        <QuickReview
          atlas={atlas}
          initialQueue={quickQueue}
          studyMode={studyMode}
          sentences={sentences}
          accent={accent}
          hideArt={hideArt}
          hideAudio={hideAudio}
          meaningCue={meaningCue}
          thinkSeconds={quickSeconds}
          onChangeThinkSeconds={updateQuickSeconds}
          onPassCard={handlePassCard}
          onMissCard={handleMissCard}
          onClose={() => setQuickOpen(false)}
          milestone={milestone}
          onDismissMilestone={() => setMilestone(null)}
        />
      )}
    </div>
  );
}

function useWindowRange(
  container: React.RefObject<HTMLDivElement | null>,
  rowHeight: number,
  rows: number,
  overscan = 4,
) {
  const [range, setRange] = useState<[number, number]>([0, 12]);
  useLayoutEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = container.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      const first = Math.max(0, Math.floor(-top / rowHeight) - overscan);
      const last = Math.min(
        rows,
        Math.ceil((window.innerHeight - top) / rowHeight) + overscan,
      );
      setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, [container, rowHeight, rows, overscan]);
  return range;
}

function useWidth(ref: React.RefObject<HTMLDivElement | null>) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    setW(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

function freqRailLabel(
  lvl: number,
  misses: number,
  isDue: boolean,
  compact?: boolean,
): string {
  if (misses > 0) return `Sai ${misses}/3`;
  if (lvl === 0) return "Mới";
  if (isDue) return `${CARD_STAGE_SHORT[lvl - 1]} · Ôn`;
  return compact ? CARD_STAGE_SHORT[lvl - 1] : CARD_STAGE_LABELS[lvl - 1];
}

/** Calibrated 7-stop spaced-memory bar (`Mới` + `6h · 1 · 2 · 4 · 7 · 15 · 30 ngày`) shown on every card. */
function CardFreqRail({
  mem,
  now,
  compact,
  onSetStage,
}: {
  mem: CardMemory | undefined;
  now: number;
  compact?: boolean;
  onSetStage: (level: number) => void;
}) {
  const lvl = cardBarLevel(mem);
  const misses = mem?.misses ?? 0;
  const isScheduled = lvl > 0 && !!mem && mem.due > now;
  const isDue = lvl > 0 && !!mem && mem.due <= now;
  const label = freqRailLabel(lvl, misses, isDue, compact);
  const pct = `${(lvl / 7) * 100}%`;
  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      className={`card-freq-rail ${compact ? "is-compact" : ""} ${isScheduled ? "is-scheduled" : ""} ${misses > 0 ? "is-warn" : isDue ? "is-due" : ""}`}
      onClick={stopBubble}
      onMouseDown={stopBubble}
      onPointerDown={stopBubble}
      onTouchStart={stopBubble}
      title={
        mem
          ? `${formatCardStageBadge(mem, now)} — kéo vạch để chỉnh (0: đặt lại · 1..7: 6h..30d)`
          : "Kéo vạch để hẹn tần suất ôn (6h · 1 · 2 · 4 · 7 · 15 · 30 ngày)"
      }
    >
      <div className="card-freq-track" style={{ "--pct": pct } as React.CSSProperties}>
        <div className="card-freq-fill" aria-hidden="true" />
        <div className="card-freq-pips" aria-hidden="true">
          {[1, 2, 3, 4, 5, 6, 7].map((step) => (
            <span
              key={step}
              className={`card-freq-pip ${lvl >= step ? "is-lit" : ""}`}
              style={{ left: `${(step / 7) * 100}%` }}
            />
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={7}
          step={1}
          value={lvl}
          onChange={(e) => {
            e.stopPropagation();
            onSetStage(Number(e.target.value));
          }}
          onClick={stopBubble}
          onKeyDown={stopBubble}
          aria-label="Điều chỉnh tần suất ôn của thẻ"
          aria-valuetext={lvl === 0 ? "Chưa học" : CARD_STAGE_LABELS[lvl - 1]}
        />
      </div>
      <span className="card-freq-label">{label}</span>
    </div>
  );
}

const SHORT_POS_LABELS: Readonly<Record<string, string>> = {
  n: "Danh từ",
  v: "Động từ",
  adj: "Tính từ",
  adv: "Trạng từ",
  prep: "Giới từ",
  conj: "Liên từ",
  pron: "Đại từ",
  other: "Khác",
};

/** Remove leading English POS prefixes (`n.`, `v.`, `adj.`, `n./v.`) so the meaning never spoils the POS quiz. */
function stripLeadingPosPrefix(zh: string): string {
  const cleaned = zh.replace(/^(?:\s*(?:n|v|vt|vi|adj|adv|prep|conj|pron|det|num|int|interj|aux|abbr)\.\s*[,/]?\s*)+/i, "").trim();
  return cleaned || zh;
}

function TypingFollowup({
  wordRef,
  studyMode,
  target,
  grammarSentence,
  mem,
  grammarSolved,
  grammarWrong,
  grammarSkipped,
  requireGrammar,
  onPickGrammar,
  onSkipGrammar,
  onCloseCard,
}: {
  wordRef: WordRef;
  studyMode: StudyMode;
  target: string;
  grammarSentence: string;
  mem: CardMemory | undefined;
  grammarSolved: boolean;
  grammarWrong: string[];
  grammarSkipped: boolean;
  requireGrammar: boolean;
  onPickGrammar: (choiceId: string, correctId: string) => void;
  onSkipGrammar: () => void;
  onCloseCard: () => void;
}) {
  const atlas = useAtlas();
  const accent = useStore((s) => s.settings.accent);
  const hideAudio = useStore((s) => s.settings.hideAudio);
  const effectiveGrammarSentence = grammarSentence || (studyMode !== "word" ? target : "");
  const quiz = useMemo(
    () => (effectiveGrammarSentence ? buildGrammarQuiz(effectiveGrammarSentence, 3) : null),
    [effectiveGrammarSentence],
  );
  const posQuiz = useMemo(() => buildPosQuiz(wordRef), [wordRef]);
  const primaryPos = useMemo(() => primaryPosCode(wordRef), [wordRef]);
  const irreg = useMemo(() => lookupCardIrregularVerb(wordRef), [wordRef]);
  const stageIdx = clampStage(mem?.stage ?? 0);
  const [posSolved, setPosSolved] = useState(false);
  const [posWrong, setPosWrong] = useState<string[]>([]);
  const [v2Val, setV2Val] = useState("");
  const [v3Val, setV3Val] = useState("");
  const [irregRevealed, setIrregRevealed] = useState(false);
  const v3InputRef = useRef<HTMLInputElement>(null);

  const hasPos = Boolean(posQuiz && posQuiz.choices.length > 0);
  const isWordMode = studyMode === "word";
  const showGrammarBlock = Boolean(
    quiz &&
    ((studyMode === "daily" && (requireGrammar || !grammarSkipped)) ||
      (studyMode !== "daily" && !grammarSkipped)),
  );
  const v2Ok = Boolean(irreg && (irregRevealed || matchesVerbForm(v2Val, irreg.v2)));
  const v3Ok = Boolean(irreg && (irregRevealed || matchesVerbForm(v3Val, irreg.v3)));
  const irregDone = Boolean(irreg && v2Ok && v3Ok);

  const handlePosPick = (code: string) => {
    if (posSolved || posWrong.includes(code)) return;
    if (wordHasPos(wordRef, code)) {
      setPosSolved(true);
      void cue("correct");
    } else {
      setPosWrong((prev) => (prev.includes(code) ? prev : [...prev, code]));
      void cue("wrong");
    }
  };

  const handleV2Change = (val: string) => {
    setV2Val(val);
    if (irreg && matchesVerbForm(val, irreg.v2)) {
      void cue("correct");
      if (!hideAudio) {
        const v2Audio = resolveVerbFormAudio(atlas, wordRef, irreg, 1, accent);
        void play(v2Audio.url, v2Audio.text, v2Audio.accent);
      }
      if (!matchesVerbForm(v3Val, irreg.v3)) {
        v3InputRef.current?.focus();
      }
    }
  };

  const handleV3Change = (val: string) => {
    setV3Val(val);
    if (irreg && matchesVerbForm(val, irreg.v3)) {
      void cue("correct");
      if (!hideAudio) {
        const v3Audio = resolveVerbFormAudio(atlas, wordRef, irreg, 2, accent);
        void play(v3Audio.url, v3Audio.text, v3Audio.accent);
      }
    }
  };

  const playIrregStage = (stage: VerbStage, e: React.SyntheticEvent) => {
    e.stopPropagation();
    if (!irreg) return;
    const targetAudio = resolveVerbFormAudio(atlas, wordRef, irreg, stage, accent);
    void play(targetAudio.url, targetAudio.text, targetAudio.accent);
  };

  const closeBtn = (
    <span
      role="button"
      tabIndex={0}
      className="tile-mem-close"
      onClick={(e) => {
        e.stopPropagation();
        onCloseCard();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.stopPropagation();
          onCloseCard();
        }
      }}
    >
      Đóng
    </span>
  );

  const meaningDisplay = wordRef.zh
    ? (hasPos && !posSolved ? stripLeadingPosPrefix(wordRef.zh) : wordRef.zh)
    : "";

  const detailsBlock = (
    <div className="tile-revealed-info" onClick={(e) => e.stopPropagation()}>
      <div className="tile-meaning-ipa">
        {wordRef.ipa && (
          <span
            className="tile-done-ipa ipa"
            role="button"
            tabIndex={0}
            title="Bấm để nghe phát âm riêng của từ"
            aria-label={`Nghe phát âm từ ${wordRef.word}`}
            onClick={(e) => {
              e.stopPropagation();
              void play(atlas.audio(wordRef, accent), wordRef.word, accent);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                void play(atlas.audio(wordRef, accent), wordRef.word, accent);
              }
            }}
          >
            {wordRef.ipa}
          </span>
        )}
        {meaningDisplay && <span className="tile-done-zh">{meaningDisplay}</span>}
      </div>
      <HistoryCaptionReveal wordId={wordRef.id} />

      {hasPos && (
        <div className="tile-pos-quiz">
          {posSolved ? (
            <div className="tile-pos-ok" role="status">
              ✓ Từ loại: {primaryPos ? SHORT_POS_LABELS[primaryPos] || primaryPos : ""}
              {wordRef.pos?.length
                ? ` (${wordRef.pos[0]}${wordRef.pos.length > 1 ? ` · phụ: ${wordRef.pos.slice(1).join(", ")}` : ""})`
                : ""}
            </div>
          ) : (
            <>
              <div className="tile-mem-mini-row">
                <span className="tile-pos-label">Từ loại (tùy chọn):</span>
              </div>
              <div className="tile-pos-choices" role="group" aria-label="Chọn từ loại">
                {(posQuiz?.choices ?? []).map(([code]) => {
                  const isWrong = posWrong.includes(code);
                  return (
                    <span
                      key={`${wordRef.id}-pos-${code}`}
                      role="button"
                      tabIndex={isWrong ? -1 : 0}
                      className={`tile-pos-choice ${isWrong ? "is-wrong" : ""}`}
                      title={POS_DESCRIPTIONS[code]}
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePosPick(code);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !isWrong) {
                          e.stopPropagation();
                          handlePosPick(code);
                        }
                      }}
                    >
                      {SHORT_POS_LABELS[code] || code}
                    </span>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {irreg && isWordMode && (
        <div className="tile-irreg-summary" role="status">
          <span className="tile-irreg-ok">✓ V1–V2–V3 ({irreg.pattern}):</span>
          <div className="tile-irreg-audio-row">
            <span
              role="button"
              tabIndex={0}
              className="tile-irreg-audio-chip"
              data-audio-kind="word"
              aria-label={`Phát âm V1 ${irreg.v1}`}
              title={`Nghe phát âm V1 (${irreg.v1})`}
              onClick={(e) => playIrregStage(0, e)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  playIrregStage(0, e);
                }
              }}
            >
              <Volume2 size={11} aria-hidden="true" />
              <b>{irreg.v1}</b>
            </span>
            <span
              role="button"
              tabIndex={0}
              className="tile-irreg-audio-chip"
              data-audio-kind="irreg-v2"
              aria-label={`Phát âm V2 ${irreg.v2}`}
              title={`Nghe phát âm V2 (${irreg.v2})`}
              onClick={(e) => playIrregStage(1, e)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  playIrregStage(1, e);
                }
              }}
            >
              <Volume2 size={11} aria-hidden="true" />
              <b>{irreg.v2}</b>
            </span>
            <span
              role="button"
              tabIndex={0}
              className="tile-irreg-audio-chip"
              data-audio-kind="irreg-v3"
              aria-label={`Phát âm V3 ${irreg.v3}`}
              title={`Nghe phát âm V3 (${irreg.v3})`}
              onClick={(e) => playIrregStage(2, e)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  playIrregStage(2, e);
                }
              }}
            >
              <Volume2 size={11} aria-hidden="true" />
              <b>{irreg.v3}</b>
            </span>
          </div>
        </div>
      )}

      {irreg && !isWordMode && (
        <div className="tile-irreg-drill" onClick={(e) => e.stopPropagation()}>
          <div className="tile-mem-mini-row">
            <span className={`tile-irreg-label ${irregDone ? "tile-irreg-ok" : ""}`}>
              {irregDone
                ? `✓ Bất quy tắc (${irreg.pattern}): xong!`
                : `Động từ bất quy tắc (${irreg.pattern}):`}
            </span>
            {!irregDone && (
              <span
                role="button"
                tabIndex={0}
                className="tile-irreg-reveal"
                onClick={(e) => {
                  e.stopPropagation();
                  setIrregRevealed(true);
                  setV2Val(irreg.v2);
                  setV3Val(irreg.v3);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.stopPropagation();
                    setIrregRevealed(true);
                    setV2Val(irreg.v2);
                    setV3Val(irreg.v3);
                  }
                }}
              >
                Hiện V2/V3
              </span>
            )}
          </div>
          <div className="tile-irreg-inputs">
            <label className={`tile-irreg-field ${v2Ok ? "is-ok" : ""}`}>
              <span className="tile-irreg-field-head">
                <span>V2{v2Ok ? ` ✓ ${irreg.v2}` : ""}</span>
                <span
                  role="button"
                  tabIndex={0}
                  className="tile-irreg-speak-btn"
                  data-audio-kind="irreg-v2"
                  aria-label={v2Ok ? `Phát âm V2 ${irreg.v2}` : "Nghe phát âm V2"}
                  title="Nghe phát âm V2"
                  onClick={(e) => {
                    e.preventDefault();
                    playIrregStage(1, e);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      playIrregStage(1, e);
                    }
                  }}
                >
                  <Volume2 size={11} aria-hidden="true" />
                </span>
              </span>
              <input
                type="text"
                className="tile-irreg-input"
                value={v2Val}
                readOnly={v2Ok}
                placeholder="Quá khứ"
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                aria-label="Gõ dạng V2 (quá khứ)"
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => handleV2Change(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") {
                    e.preventDefault();
                    v3InputRef.current?.focus();
                  } else if (e.key === "Escape") {
                    onCloseCard();
                  }
                }}
              />
            </label>
            <label className={`tile-irreg-field ${v3Ok ? "is-ok" : ""}`}>
              <span className="tile-irreg-field-head">
                <span>V3{v3Ok ? ` ✓ ${irreg.v3}` : ""}</span>
                <span
                  role="button"
                  tabIndex={0}
                  className="tile-irreg-speak-btn"
                  data-audio-kind="irreg-v3"
                  aria-label={v3Ok ? `Phát âm V3 ${irreg.v3}` : "Nghe phát âm V3"}
                  title="Nghe phát âm V3"
                  onClick={(e) => {
                    e.preventDefault();
                    playIrregStage(2, e);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      playIrregStage(2, e);
                    }
                  }}
                >
                  <Volume2 size={11} aria-hidden="true" />
                </span>
              </span>
              <input
                ref={v3InputRef}
                type="text"
                className="tile-irreg-input"
                value={v3Val}
                readOnly={v3Ok}
                placeholder="Phân từ 2"
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                aria-label="Gõ dạng V3 (phân từ 2)"
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => handleV3Change(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Escape") {
                    onCloseCard();
                  }
                }}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );

  if (showGrammarBlock && quiz) {
    if (grammarSolved) {
      return (
        <>
          {detailsBlock}
          <div className="tile-grammar-box" onClick={(e) => e.stopPropagation()}>
            <div className="tile-mem-mini-row">
              <span className="tile-grammar-ok">✓ Ngữ pháp: {quiz.answer.label}</span>
              {closeBtn}
            </div>
            {studyMode !== "daily" && (
              <p className="tile-grammar-prompt" lang="en">
                {effectiveGrammarSentence}
              </p>
            )}
            <div className="tile-grammar-hint">{quiz.answer.hint}</div>
          </div>
        </>
      );
    }

    return (
      <>
        {detailsBlock}
        <div className="tile-grammar-box" onClick={(e) => e.stopPropagation()}>
          <div className="tile-mem-mini-row">
            <div className="tile-grammar-label">
              {requireGrammar ? "Ôn ngữ pháp (chọn 1/3):" : "Ngữ pháp (tùy chọn):"}
            </div>
            {!requireGrammar && (
              <span
                role="button"
                tabIndex={0}
                className="tile-mem-close"
                onClick={(e) => {
                  e.stopPropagation();
                  onSkipGrammar();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.stopPropagation();
                    onSkipGrammar();
                  }
                }}
              >
                Bỏ qua
              </span>
            )}
          </div>
          {studyMode !== "daily" && (
            <p className="tile-grammar-prompt" lang="en">
              {effectiveGrammarSentence}
            </p>
          )}
          <div className="tile-grammar-choices" role="group" aria-label="Chọn dạng ngữ pháp">
            {quiz.choices.map((c) => {
              const isWrong = grammarWrong.includes(c.id);
              return (
                <span
                  key={`${wordRef.id}-${c.id}`}
                  role="button"
                  tabIndex={isWrong ? -1 : 0}
                  className={`tile-grammar-btn ${isWrong ? "is-wrong" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isWrong) onPickGrammar(c.id, quiz.answer.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isWrong) {
                      e.stopPropagation();
                      onPickGrammar(c.id, quiz.answer.id);
                    }
                  }}
                  title={c.hint}
                >
                  {c.label}
                </span>
              );
            })}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {detailsBlock}
      <div className="tile-mem-mini" onClick={(e) => e.stopPropagation()}>
        <div className="tile-mem-mini-row">
          <span className="tile-mem-due">Đã hẹn · Mốc {CARD_STAGE_LABELS[stageIdx]}</span>
          {closeBtn}
        </div>
      </div>
    </>
  );
}

const GRAMMAR_DECK_KEY = "word-atlas:grammar-deck";

function readGrammarDeck(): GrammarDeckState {
  try {
    const raw = localStorage.getItem(GRAMMAR_DECK_KEY);
    return raw ? sanitizeGrammarDeck(JSON.parse(raw)) : { bag: [] };
  } catch {
    return { bag: [] };
  }
}

function writeGrammarDeck(deck: GrammarDeckState): void {
  try {
    localStorage.setItem(GRAMMAR_DECK_KEY, JSON.stringify(deck));
  } catch {
    /* optional storage */
  }
}

/** Shared inline-typing hook used identically by both `VirtualGrid` tiles and `VirtualList` rows. */
function useInlineTyping({
  atlas,
  studyMode,
  sentences,
  groupedDailySentences,
  atlasMemory,
  accent,
  hideAudio,
  onKeepCard,
  onDismissCard,
  onPassCard,
  onMissCard,
}: {
  atlas: Atlas;
  studyMode: StudyMode;
  sentences: Record<string, [string, string]> | null;
  groupedDailySentences: Map<GrammarCategoryId, GrammarSentenceItem[]> | null;
  atlasMemory: Record<string, CardMemory>;
  accent: "uk" | "us";
  hideAudio: boolean;
  onKeepCard: (id: string) => void;
  onDismissCard: (id: string) => void;
  onPassCard: (id: string, customPace?: number) => CardMemory;
  onMissCard: (id: string) => { memory: CardMemory; demoted: boolean };
}) {
  const [typingId, setTypingId] = useState<string | null>(null);
  const [typedValue, setTypedValue] = useState<string>("");
  const [isSuccess, setIsSuccess] = useState<boolean>(false);
  const [answerShown, setAnswerShown] = useState<boolean>(false);
  const [typingError, setTypingError] = useState<string | null>(null);
  const [grammarSolved, setGrammarSolved] = useState<boolean>(false);
  const [grammarWrong, setGrammarWrong] = useState<string[]>([]);
  const [grammarSkipped, setGrammarSkipped] = useState<boolean>(false);
  const [awaitingGrammarReview, setAwaitingGrammarReview] = useState<boolean>(false);
  const [drawnGrammar, setDrawnGrammar] = useState<GrammarSentenceItem | null>(null);
  const [irregStage, setIrregStage] = useState<0 | 1 | 2>(0);
  const typingInputRef = useRef<HTMLInputElement>(null);
  const typingPromptRef = useRef<HTMLDivElement>(null);

  const drawNextGrammar = () => {
    if (!groupedDailySentences) return null;
    const { item, nextDeck } = drawBalancedGrammarSentence(groupedDailySentences, readGrammarDeck());
    writeGrammarDeck(nextDeck);
    return item;
  };

  const resetTypingState = () => {
    setTypedValue("");
    setIsSuccess(false);
    setAnswerShown(false);
    setTypingError(null);
    setGrammarSolved(false);
    setGrammarWrong([]);
    setGrammarSkipped(false);
    setAwaitingGrammarReview(false);
    setDrawnGrammar(null);
    setIrregStage(0);
  };

  const closeTyping = (id: string) => {
    setTypingId(null);
    resetTypingState();
    onDismissCard(id);
  };

  const toggleTyping = (w: WordRef, e: React.SyntheticEvent) => {
    e.stopPropagation();
    if (studyMode !== "word" && !sentences) {
      toast("Đang tải câu mẫu, vui lòng chờ giây lát...", "info");
      return;
    }
    if (typingId === w.id) {
      closeTyping(w.id);
    } else {
      if (typingId) onDismissCard(typingId);
      setTypingId(w.id);
      resetTypingState();
      if (studyMode !== "daily" && groupedDailySentences) {
        setDrawnGrammar(drawNextGrammar());
      }
      onKeepCard(w.id);
      if (!hideAudio) {
        const audio = resolveStudyAudio(
          atlas,
          studyMode,
          w,
          sentences?.[w.id]?.[0] || "",
          accent,
        );
        void play(audio.url, audio.text, audio.accent);
      }
      requestAnimationFrame(() => followCaret(typingPromptRef.current));
      setTimeout(() => typingInputRef.current?.focus(), 40);
    }
  };

  const getIrregStepMeta = (w: WordRef, stage: 0 | 1 | 2) => {
    if (studyMode !== "word") return null;
    const irreg = lookupCardIrregularVerb(w);
    if (!irreg) return null;
    const expected = stage === 0 ? w.word : stage === 1 ? irreg.v2 : irreg.v3;
    const displayTarget = primaryVerbForm(expected);
    const candidates = verbFormCandidates(expected);
    return { irreg, stage, expected, displayTarget, candidates };
  };

  const evaluateAttempt = (
    next: string,
    target: string,
    w: WordRef,
    forceCheck = false,
  ) => {
    if (isSuccess) return;
    const stepMeta = getIrregStepMeta(w, irregStage);
    const activeTarget = stepMeta ? stepMeta.displayTarget : target;
    const d = forceCheck ? { total: 0, correct: 0 } : typingDelta(typedValue, next, activeTarget);
    const normNext = clean(next);
    const normTarget = clean(activeTarget);

    const matched = stepMeta
      ? matchesVerbForm(next, stepMeta.expected) || (normNext.length >= normTarget.length && same(next.trimEnd(), activeTarget))
      : normNext.length >= normTarget.length && same(next.trimEnd(), target);

    if (matched) {
      if (stepMeta && stepMeta.stage < 2) {
        const nextStage = (stepMeta.stage + 1) as 1 | 2;
        void cue("correct");
        setTypedValue("");
        if (typingInputRef.current) typingInputRef.current.value = "";
        setTypingError(null);
        setAnswerShown(false);
        setIrregStage(nextStage);
        if (!hideAudio) {
          const nextAudio = resolveVerbFormAudio(atlas, w, stepMeta.irreg, nextStage, accent);
          void play(nextAudio.url, nextAudio.text, nextAudio.accent);
        }
        requestAnimationFrame(() => followCaret(typingPromptRef.current));
        setTimeout(() => typingInputRef.current?.focus(), 10);
        return;
      }
      if (d.total > 0) void cue("key");
      setTypedValue(next);
      if (studyMode !== "daily" && !drawnGrammar && groupedDailySentences) {
        setDrawnGrammar(drawNextGrammar());
      }
      setIsSuccess(true);
      setTypingError(null);
      setAnswerShown(false);
      void cue("correct");
      if (!hideAudio) {
        if (stepMeta) {
          const triad = `${verbSpokenText(w.word, 0)}, ${verbSpokenText(stepMeta.irreg.v2, 1)}, ${verbSpokenText(stepMeta.irreg.v3, 2)}`;
          void play(null, triad, accent);
        } else {
          const audio = resolveStudyAudio(
            atlas,
            studyMode,
            w,
            sentences?.[w.id]?.[0] || "",
            accent,
          );
          void play(audio.url, audio.text, audio.accent);
        }
      }
      if (requiresGrammarOnReview(studyMode, atlasMemory[w.id])) {
        setAwaitingGrammarReview(true);
      } else {
        onPassCard(w.id);
      }
      return;
    }

    // Immediate reset on ANY mistyped character (or failed Enter check) so learner re-types from char 0.
    let mismatch: string | null = null;
    if (!forceCheck && d.total > 0) {
      if (stepMeta) {
        const lowered = next.trim().toLowerCase().replace(/\s+/g, " ");
        const validPrefix = stepMeta.candidates.some((c) => c.startsWith(lowered));
        if (!validPrefix) mismatch = Array.from(next).at(-1) ?? null;
      } else {
        mismatch = firstMismatchChar(next, target);
      }
    }
    if (mismatch || (forceCheck && next.trim().length > 0)) {
      const res = onMissCard(w.id);
      void cue("wrong");
      setTypedValue("");
      if (typingInputRef.current) typingInputRef.current.value = "";
      const wrongHint = mismatch ? `Sai '${mismatch}'` : "Chưa đúng";
      setTypingError(
        res.demoted
          ? `Sai quá 3 lần — lùi mốc ${CARD_STAGE_LABELS[res.memory.stage]}`
          : `${wrongHint} (${res.memory.misses}/3) — gõ lại từ đầu`,
      );
      requestAnimationFrame(() => followCaret(typingPromptRef.current));
      setTimeout(() => typingInputRef.current?.focus(), 10);
      return;
    }

    if (!forceCheck) {
      if (d.total > 0) void cue("key");
      if (typingError) setTypingError(null);
      setTypedValue(next);
      requestAnimationFrame(() => followCaret(typingPromptRef.current));
    }
  };

  const pickGrammar = (choiceId: string, correctId: string, wordId: string) => {
    if (choiceId === correctId) {
      setGrammarSolved(true);
      void cue("correct");
      if (awaitingGrammarReview) {
        setAwaitingGrammarReview(false);
        onPassCard(wordId);
      }
    } else {
      setGrammarWrong((prev) => (prev.includes(choiceId) ? prev : [...prev, choiceId]));
    }
  };

  const revealAnswer = (id: string) => {
    onMissCard(id);
    setTypingError(null);
    setAnswerShown(true);
  };

  return {
    typingId,
    setTypingId,
    typedValue,
    isSuccess,
    answerShown,
    typingError,
    grammarSolved,
    grammarWrong,
    grammarSkipped,
    setGrammarSkipped,
    awaitingGrammarReview,
    drawnGrammar,
    irregStage,
    typingInputRef,
    typingPromptRef,
    toggleTyping,
    closeTyping,
    handleTypingChange: (next: string, target: string, w: WordRef) =>
      evaluateAttempt(next, target, w, false),
    handleTypingEnter: (target: string, w: WordRef) =>
      evaluateAttempt(typedValue, target, w, true),
    pickGrammar,
    revealAnswer,
  };
}

function VirtualGrid({
  items,
  cards,
  atlasMemory,
  now,
  hideWords,
  hideArt,
  hideAudio,
  meaningCue,
  studyMode,
  sentences,
  groupedDailySentences,
  onSelectWord,
  onKeepCard,
  onDismissCard,
  onPassCard,
  onMissCard,
  onSetStage,
}: {
  items: WordRef[];
  cards: Record<string, { s: number; st: number }>;
  atlasMemory: Record<string, CardMemory>;
  now: number;
  hideWords: boolean;
  hideArt: boolean;
  hideAudio: boolean;
  meaningCue: boolean;
  studyMode: StudyMode;
  sentences: Record<string, [string, string]> | null;
  groupedDailySentences: Map<GrammarCategoryId, GrammarSentenceItem[]> | null;
  onSelectWord: (id: string, illoEl: HTMLElement | null) => void;
  onKeepCard: (id: string) => void;
  onDismissCard: (id: string) => void;
  onPassCard: (id: string, customPace?: number) => CardMemory;
  onMissCard: (id: string) => { memory: CardMemory; demoted: boolean };
  onSetStage: (id: string, level: number) => CardMemory | undefined;
}) {
  const atlas = useAtlas();
  const accent = useStore((s) => s.settings.accent);
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const gap = width < 560 ? 10 : 16;
  const cols = Math.max(
    2,
    Math.floor((width + gap) / ((width < 560 ? 150 : 188) + gap)),
  );
  const cell = (width - gap * (cols - 1)) / cols;
  const isSentence = studyMode !== "word";
  const rowH = cell + (isSentence ? (width < 560 ? 142 : 152) : (width < 560 ? 104 : 112)) + gap;
  const rows = Math.ceil(items.length / cols);
  const [a, b] = useWindowRange(box, rowH, rows, 8);

  const [peeking, setPeeking] = useState<Record<string, boolean>>({});
  const [peekingIpa, setPeekingIpa] = useState<Record<string, boolean>>({});
  const [peekingArt, setPeekingArt] = useState<Record<string, boolean>>({});
  const timerRef = useRef<Record<string, number>>({});
  const timerIpaRef = useRef<Record<string, number>>({});
  const timerArtRef = useRef<Record<string, number>>({});

  const {
    typingId,
    typedValue,
    isSuccess,
    answerShown,
    typingError,
    grammarSolved,
    grammarWrong,
    grammarSkipped,
    setGrammarSkipped,
    awaitingGrammarReview,
    drawnGrammar,
    irregStage,
    typingInputRef,
    typingPromptRef,
    toggleTyping,
    closeTyping,
    handleTypingChange,
    handleTypingEnter,
    pickGrammar,
    revealAnswer,
  } = useInlineTyping({
    atlas,
    studyMode,
    sentences,
    groupedDailySentences,
    atlasMemory,
    accent,
    hideAudio,
    onKeepCard,
    onDismissCard,
    onPassCard,
    onMissCard,
  });

  /** Uncover one picture for a second, the same window the eye button uses for the word. */
  const peekArt = (w: WordRef, e: React.SyntheticEvent) => {
    e.stopPropagation();
    const id = w.id;
    if (timerArtRef.current[id]) window.clearTimeout(timerArtRef.current[id]);
    setPeekingArt((prev) => ({ ...prev, [id]: true }));
    timerArtRef.current[id] = window.setTimeout(() => {
      setPeekingArt((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      delete timerArtRef.current[id];
    }, 1000);
  };

  const peek = (w: WordRef, e: React.SyntheticEvent) => {
    e.stopPropagation();
    const id = w.id;
    if (timerRef.current[id]) {
      window.clearTimeout(timerRef.current[id]);
    }
    setPeeking((prev) => ({ ...prev, [id]: true }));
    if (!hideAudio) {
      const audio = resolveStudyAudio(
        atlas,
        studyMode,
        w,
        sentences?.[w.id]?.[0] || "",
        accent,
      );
      void play(audio.url, audio.text, audio.accent);
    }
    timerRef.current[id] = window.setTimeout(() => {
      setPeeking((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      delete timerRef.current[id];
    }, 1000);
  };

  const peekIpa = (w: WordRef, e: React.SyntheticEvent) => {
    e.stopPropagation();
    const id = w.id;
    if (timerIpaRef.current[id]) {
      window.clearTimeout(timerIpaRef.current[id]);
    }
    setPeekingIpa((prev) => ({ ...prev, [id]: true }));
    const audio = resolveStudyAudio(
      atlas,
      studyMode,
      w,
      sentences?.[w.id]?.[0] || "",
      accent,
    );
    void play(audio.url, audio.text, audio.accent);
    timerIpaRef.current[id] = window.setTimeout(() => {
      setPeekingIpa((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      delete timerIpaRef.current[id];
    }, 1200);
  };

  useMountEffect(() => {
    const timers = timerRef.current;
    const ipaTimers = timerIpaRef.current;
    const artTimers = timerArtRef.current;
    return () => {
      Object.values(timers).forEach((t) => window.clearTimeout(t));
      Object.values(ipaTimers).forEach((t) => window.clearTimeout(t));
      Object.values(artTimers).forEach((t) => window.clearTimeout(t));
    };
  });

  const visible: React.ReactNode[] = [];
  if (width > 0)
    for (let r = a; r < b; r++)
      for (let c = 0; c < cols; c++) {
        const w = items[r * cols + c];
        if (!w) break;
        const card = cards[w.id];
        const st = card
          ? card.st === 2 && card.s >= 21
            ? "is-mastered"
            : "is-learning"
          : "";
        const isPeeking = !!peeking[w.id];
        const isPeekingIpa = !!peekingIpa[w.id];
        const isPeekingArt = !!peekingArt[w.id];
        const isTyping = typingId === w.id;
        const showWord = !hideWords || isPeeking;
        const showIpa = !hideWords || isPeeking || isPeekingIpa;
        const sentencePair = sentences?.[w.id];
        const sentenceEn = sentencePair?.[0] || "";
        const sentenceZh = sentencePair?.[1] || "";
        const target = isSentence ? (sentenceEn || w.word) : w.word;
        const wIrreg = !isSentence ? lookupCardIrregularVerb(w) : null;
        const stepExpected = wIrreg
          ? (irregStage === 0 ? w.word : irregStage === 1 ? wIrreg.v2 : wIrreg.v3)
          : target;
        const promptTarget = wIrreg ? primaryVerbForm(stepExpected) : target;
        const mem = atlasMemory[w.id];
        const isMemDone = !!mem && mem.due > now && !isTyping;
        const studyLabel = studyActionLabel(mem);
        const tileAudio = resolveStudyAudio(atlas, studyMode, w, sentenceEn, accent);
        const typingAudio = wIrreg && !isSuccess
          ? resolveVerbFormAudio(atlas, w, wIrreg, irregStage, accent)
          : tileAudio;
        const cueMeaning = isSentence
          ? (sentenceZh || w.zh)
          : stripLeadingPosPrefix(w.zh);

        let tileBody: React.ReactNode;
        if (isTyping) {
          tileBody = (
            <span
              className="tile-text tile-inline-typing"
              onClick={(e) => {
                e.stopPropagation();
                typingInputRef.current?.focus();
              }}
            >
              <div className="tile-typing-header">
                <span
                  className="tile-typing-hint"
                  title={
                    hideAudio
                      ? "Âm thanh tự động đang tắt — nhấp loa để nghe hé lộ"
                      : isSentence
                        ? "Nghe lại âm thanh câu để tự gõ"
                        : wIrreg && !isSuccess && irregStage > 0
                          ? `Nghe phát âm V${irregStage + 1}`
                          : "Nghe phát âm của từ vựng này"
                  }
                >
                  <span
                    className={`tile-typing-audio-btn ${hideAudio ? "is-audio-muted" : ""}`}
                    role="button"
                    tabIndex={0}
                    data-audio-kind={typingAudio.kind}
                    data-audio-url={typingAudio.url ?? ""}
                    onClick={(e) => {
                      e.stopPropagation();
                      void play(typingAudio.url, typingAudio.text, typingAudio.accent);
                      typingInputRef.current?.focus();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.stopPropagation();
                        void play(typingAudio.url, typingAudio.text, typingAudio.accent);
                        typingInputRef.current?.focus();
                      }
                    }}
                    aria-label={
                      isSentence
                        ? "Nghe lại âm thanh câu"
                        : wIrreg && !isSuccess && irregStage > 0
                          ? `Nghe phát âm V${irregStage + 1}`
                          : "Nghe phát âm của từ vựng này"
                    }
                  >
                    {hideAudio ? <VolumeX size={12} /> : <Volume2 size={12} />} <span>Nghe</span>
                  </span>
                </span>
                {isSuccess && (
                  <span className="tile-typing-done" role="status">
                    ✓ Chính xác!
                  </span>
                )}
                {!isSuccess && !answerShown && (
                  <span
                    className="tile-typing-reveal"
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      revealAnswer(w.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.stopPropagation();
                        revealAnswer(w.id);
                      }
                    }}
                    title="Xem đáp án (tính 1 lần sai — sai quá 3 lần lùi mốc)"
                    aria-label="Xem đáp án"
                  >
                    Đáp án
                  </span>
                )}
                <span
                  className="tile-typing-close"
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTyping(w.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.stopPropagation();
                      closeTyping(w.id);
                    }
                  }}
                  title="Đóng chế độ gõ (Esc)"
                  aria-label="Đóng"
                >
                  <X size={12} />
                </span>
              </div>
              {!isSuccess && meaningCue && cueMeaning && (
                <div className="tile-typing-meaning-cue">{cueMeaning}</div>
              )}
              {!isSuccess && wIrreg && (
                <div className="tile-irreg-steps" aria-label="Tiến độ gõ động từ bất quy tắc V1 V2 V3">
                  {irregStage > 0 ? (
                    <span
                      role="button"
                      tabIndex={0}
                      className="tile-irreg-step is-done is-clickable"
                      data-audio-kind="word"
                      aria-label={`Nghe lại V1 ${wIrreg.v1}`}
                      title={`Nghe lại V1 (${wIrreg.v1})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const a = resolveVerbFormAudio(atlas, w, wIrreg, 0, accent);
                        void play(a.url, a.text, a.accent);
                        typingInputRef.current?.focus();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          e.stopPropagation();
                          const a = resolveVerbFormAudio(atlas, w, wIrreg, 0, accent);
                          void play(a.url, a.text, a.accent);
                          typingInputRef.current?.focus();
                        }
                      }}
                    >
                      <Volume2 size={10} aria-hidden="true" /> V1 ✓ {wIrreg.v1}
                    </span>
                  ) : (
                    <span className="tile-irreg-step is-active">V1 · 1/3</span>
                  )}
                  {irregStage > 1 ? (
                    <span
                      role="button"
                      tabIndex={0}
                      className="tile-irreg-step is-done is-clickable"
                      data-audio-kind="irreg-v2"
                      aria-label={`Nghe lại V2 ${wIrreg.v2}`}
                      title={`Nghe lại V2 (${wIrreg.v2})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const a = resolveVerbFormAudio(atlas, w, wIrreg, 1, accent);
                        void play(a.url, a.text, a.accent);
                        typingInputRef.current?.focus();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          e.stopPropagation();
                          const a = resolveVerbFormAudio(atlas, w, wIrreg, 1, accent);
                          void play(a.url, a.text, a.accent);
                          typingInputRef.current?.focus();
                        }
                      }}
                    >
                      <Volume2 size={10} aria-hidden="true" /> V2 ✓ {wIrreg.v2}
                    </span>
                  ) : (
                    <span className={`tile-irreg-step ${irregStage === 1 ? "is-active" : ""}`}>V2 · 2/3</span>
                  )}
                  <span className={`tile-irreg-step ${irregStage === 2 ? "is-active" : ""}`}>
                    V3 · 3/3
                  </span>
                </div>
              )}
              {!isSuccess && typingError && (
                <div className="tile-typing-error" role="status">
                  {typingError}
                </div>
              )}
              <div
                ref={typingPromptRef}
                className={`tile-typing-prompt ${answerShown || isSuccess ? "is-answer" : ""}`}
                lang="en"
              >
                {promptCells(isSuccess ? target : promptTarget, typedValue, answerShown || isSuccess).map((cell, k) => (
                  <span key={k} className={cell.cls}>
                    {cell.ch}
                  </span>
                ))}
              </div>
              {isSuccess && (
                <TypingFollowup
                  wordRef={w}
                  studyMode={studyMode}
                  target={target}
                  grammarSentence={studyMode === "daily" ? sentenceEn : (drawnGrammar?.en || sentenceEn)}
                  mem={mem}
                  grammarSolved={grammarSolved}
                  grammarWrong={grammarWrong}
                  grammarSkipped={grammarSkipped}
                  requireGrammar={awaitingGrammarReview}
                  onPickGrammar={(choiceId, correctId) => pickGrammar(choiceId, correctId, w.id)}
                  onSkipGrammar={() => setGrammarSkipped(true)}
                  onCloseCard={() => closeTyping(w.id)}
                />
              )}
              {!isSuccess && (
                <input
                  ref={typingInputRef}
                  className="tile-typing-input"
                  value={typedValue}
                  readOnly={answerShown}
                  onChange={(ev) => handleTypingChange(ev.target.value, target, w)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Escape") {
                      ev.stopPropagation();
                      closeTyping(w.id);
                    } else if (ev.key === "Enter") {
                      ev.preventDefault();
                      ev.stopPropagation();
                      handleTypingEnter(target, w);
                    }
                  }}
                  onClick={(ev) => ev.stopPropagation()}
                  autoFocus
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Gõ từ để luyện tập"
                />
              )}
            </span>
          );
        } else if (isSentence) {
          tileBody = (
            <span className="tile-text tile-text-sentence">
              <div className="tile-sentence-header">
                <span className="tile-word-sub" lang="en">
                  {showWord ? w.word : "••••••"}
                </span>
                <div className="tile-actions">
                  {hideWords && (
                    <>
                      <span
                        className={`tile-peek-btn tile-peek-audio-btn ${isPeekingIpa ? "is-peeking-audio" : ""} ${hideAudio ? "is-audio-muted" : ""}`}
                        role="button"
                        tabIndex={0}
                        data-audio-kind={tileAudio.kind}
                        data-audio-url={tileAudio.url ?? ""}
                        onClick={(e) => peekIpa(w, e)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") peekIpa(w, e);
                        }}
                        title={hideAudio ? "Âm thanh đang tắt — nhấp để nghe hé lộ câu" : "Nghe phát âm câu (không hiện chữ)"}
                        aria-label="Nghe phát âm câu"
                      >
                        {hideAudio ? <VolumeX size={13} /> : <Volume2 size={13} />}
                      </span>
                      <span
                        className={`tile-peek-btn ${isPeeking ? "is-peeking" : ""}`}
                        role="button"
                        tabIndex={0}
                        onClick={(e) => peek(w, e)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") peek(w, e);
                        }}
                        title="Hé lộ câu trong 1 giây"
                        aria-label="Hé lộ câu trong 1 giây"
                      >
                        <Eye size={13} />
                      </span>
                    </>
                  )}
                  <span
                    className={`tile-peek-btn tile-typing-btn ${isTyping ? "is-typing-on" : ""} ${studyLabel === "Ôn tập" ? "is-review-btn" : ""}`}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => toggleTyping(w, e)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") toggleTyping(w, e);
                    }}
                    title={isTyping ? "Tắt luyện gõ" : `${studyLabel} câu này (gõ ẩn chữ)`}
                    aria-label={`${studyLabel} câu này`}
                  >
                    {studyLabel}
                  </span>
                </div>
              </div>
              <p
                className={`tile-sentence-en ${showWord ? (isPeeking ? "is-revealed" : "") : "is-masked"}`}
                lang="en"
                onClick={hideWords && !isPeeking ? (e) => peek(w, e) : undefined}
                title={hideWords && !isPeeking ? "Nhấp để nghe & xem trong 1s" : undefined}
              >
                {showWord
                  ? (sentenceEn ? highlightHeadword(sentenceEn, w.word) : w.word)
                  : (sentenceEn ? sentenceEn.replace(/[a-zA-Z0-9 ]/g, "•") : "•••••••••••••••••••••••••••••••••••")}
              </p>
              <p
                className={`tile-sentence-zh ${showWord ? (isPeeking ? "is-revealed" : "") : meaningCue ? "is-meaning-cue" : "is-masked"}`}
                onClick={hideWords && !isPeeking ? (e) => peek(w, e) : undefined}
                title={hideWords && !isPeeking ? "Nhấp để nghe & xem trong 1s" : undefined}
              >
                {showWord || meaningCue ? (sentenceZh || w.zh) : "Chạm để xem & nghe 1s"}
              </p>
            </span>
          );
        } else {
          tileBody = (
            <span className="tile-text">
              <span
                className={`tile-word ${showWord ? (isPeeking ? "is-revealed" : "") : "is-masked"}`}
                lang="en"
                onClick={hideWords && !isPeeking ? (e) => peek(w, e) : undefined}
                title={hideWords && !isPeeking ? "Nhấp để xem trong 1s" : undefined}
              >
                {showWord ? w.word : "••••••"}
              </span>
              <div className="tile-actions">
                {hideWords && (
                  <>
                    <span
                      className={`tile-peek-btn tile-peek-audio-btn ${isPeekingIpa ? "is-peeking-audio" : ""} ${hideAudio ? "is-audio-muted" : ""}`}
                      role="button"
                      tabIndex={0}
                      data-audio-kind={tileAudio.kind}
                      data-audio-url={tileAudio.url ?? ""}
                      onClick={(e) => peekIpa(w, e)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") peekIpa(w, e);
                      }}
                      title={hideAudio ? "Âm thanh đang tắt — nhấp để nghe hé lộ từ" : "Nghe phát âm từ & xem phiên âm (không hiện chữ)"}
                      aria-label="Nghe phát âm từ & xem phiên âm"
                    >
                      {hideAudio ? <VolumeX size={13} /> : <Volume2 size={13} />}
                    </span>
                    <span
                      className={`tile-peek-btn ${isPeeking ? "is-peeking" : ""}`}
                      role="button"
                      tabIndex={0}
                      onClick={(e) => peek(w, e)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") peek(w, e);
                      }}
                      title="Hé lộ từ trong 1 giây"
                      aria-label="Hé lộ từ trong 1 giây"
                    >
                      <Eye size={13} />
                    </span>
                  </>
                )}
                <span
                  className={`tile-peek-btn tile-typing-btn ${isTyping ? "is-typing-on" : ""} ${studyLabel === "Ôn tập" ? "is-review-btn" : ""}`}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => toggleTyping(w, e)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") toggleTyping(w, e);
                  }}
                  title={isTyping ? "Tắt luyện gõ" : `${studyLabel} từ này (nghe phát âm & gõ ẩn chữ)`}
                  aria-label={`${studyLabel} từ này`}
                >
                  {studyLabel}
                </span>
              </div>
              <div className="tile-meta-row">
                <span
                  className={`tile-ipa ipa ${showIpa ? (isPeeking || isPeekingIpa ? "is-revealed" : "") : "is-masked"}`}
                  onClick={hideWords && !isPeeking && !isPeekingIpa ? (e) => peekIpa(w, e) : undefined}
                  title={hideWords && !isPeeking && !isPeekingIpa ? "Nhấp để nghe & xem phiên âm" : undefined}
                >
                  {showIpa ? (w.ipa || "") : "••••••"}
                </span>
              </div>
              <span
                className={`tile-zh ${showWord ? (isPeeking ? "is-revealed" : "") : meaningCue ? "is-meaning-cue" : "is-masked"}`}
                onClick={hideWords && !isPeeking ? (e) => peek(w, e) : undefined}
                title={hideWords && !isPeeking ? "Nhấp để xem trong 1s" : undefined}
              >
                {showWord ? w.zh : meaningCue ? cueMeaning : "Chạm để xem 1s"}
              </span>
            </span>
          );
        }

        visible.push(
          <div
            key={w.id}
            role="button"
            tabIndex={0}
            data-sentences-ready={isSentence && !sentences ? "0" : "1"}
            className={`tile ${st} ${isMemDone ? "is-mem-done" : ""} ${isPeeking ? "is-peeking-card" : ""} ${isTyping ? "is-typing-card" : ""} ${isTyping && isSuccess ? "is-done-card" : ""}`}
            style={{
              transform: `translate(${c * (cell + gap)}px, ${r * rowH}px)`,
              width: cell,
              height: isTyping ? "auto" : rowH - gap,
              minHeight: isTyping ? rowH - gap : undefined,
            }}
            onClick={(e) => {
              if (isTyping) {
                typingInputRef.current?.focus();
                return;
              }
              onSelectWord(w.id, e.currentTarget.querySelector<HTMLElement>(".illo"));
            }}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget || isTyping) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectWord(w.id, e.currentTarget.querySelector<HTMLElement>(".illo"));
              }
            }}
          >
            <Illustration
              src={atlas.img(w, "thumb")}
              word={w.word}
              topic={w.topic}
              eager
              veiled={hideArt && !isPeekingArt}
              onVeilClick={(e) => peekArt(w, e)}
            />
            <span className="tile-no">
              № {String(w.order + 1).padStart(4, "0")}
            </span>
            {tileBody}
            <CardFreqRail mem={mem} now={now} onSetStage={(lvl) => onSetStage(w.id, lvl)} />
          </div>,
        );
      }
  return (
    <div ref={box} className="vgrid" style={{ height: rows * rowH }}>
      {visible}
    </div>
  );
}

function VirtualList({
  items,
  cards,
  atlasMemory,
  now,
  hideWords,
  hideArt,
  hideAudio,
  meaningCue,
  studyMode,
  sentences,
  groupedDailySentences,
  onSelectWord,
  onKeepCard,
  onDismissCard,
  onPassCard,
  onMissCard,
  onSetStage,
}: {
  items: WordRef[];
  cards: Record<string, { s: number; st: number }>;
  atlasMemory: Record<string, CardMemory>;
  now: number;
  hideWords: boolean;
  hideArt: boolean;
  hideAudio: boolean;
  meaningCue: boolean;
  studyMode: StudyMode;
  sentences: Record<string, [string, string]> | null;
  groupedDailySentences: Map<GrammarCategoryId, GrammarSentenceItem[]> | null;
  onSelectWord: (id: string) => void;
  onKeepCard: (id: string) => void;
  onDismissCard: (id: string) => void;
  onPassCard: (id: string, customPace?: number) => CardMemory;
  onMissCard: (id: string) => { memory: CardMemory; demoted: boolean };
  onSetStage: (id: string, level: number) => CardMemory | undefined;
}) {
  const atlas = useAtlas();
  const accent = useStore((s) => s.settings.accent);
  const box = useRef<HTMLDivElement>(null);
  const isSentence = studyMode !== "word";
  const rowH = isSentence ? 96 : 90;
  const [a, b] = useWindowRange(box, rowH, items.length, 8);

  const [peeking, setPeeking] = useState<Record<string, boolean>>({});
  const [peekingIpa, setPeekingIpa] = useState<Record<string, boolean>>({});
  const [peekingArt, setPeekingArt] = useState<Record<string, boolean>>({});
  const timerRef = useRef<Record<string, number>>({});
  const timerIpaRef = useRef<Record<string, number>>({});
  const timerArtRef = useRef<Record<string, number>>({});

  const {
    typingId,
    typedValue,
    isSuccess,
    answerShown,
    typingError,
    grammarSolved,
    grammarWrong,
    grammarSkipped,
    setGrammarSkipped,
    awaitingGrammarReview,
    drawnGrammar,
    irregStage,
    typingInputRef,
    typingPromptRef,
    toggleTyping,
    closeTyping,
    handleTypingChange,
    handleTypingEnter,
    pickGrammar,
    revealAnswer,
  } = useInlineTyping({
    atlas,
    studyMode,
    sentences,
    groupedDailySentences,
    atlasMemory,
    accent,
    hideAudio,
    onKeepCard,
    onDismissCard,
    onPassCard,
    onMissCard,
  });

  /** Uncover one picture for a second, the same window the eye button uses for the word. */
  const peekArt = (w: WordRef, e: React.SyntheticEvent) => {
    e.stopPropagation();
    const id = w.id;
    if (timerArtRef.current[id]) window.clearTimeout(timerArtRef.current[id]);
    setPeekingArt((prev) => ({ ...prev, [id]: true }));
    timerArtRef.current[id] = window.setTimeout(() => {
      setPeekingArt((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      delete timerArtRef.current[id];
    }, 1000);
  };

  const peek = (w: WordRef, e: React.SyntheticEvent) => {
    e.stopPropagation();
    const id = w.id;
    if (timerRef.current[id]) {
      window.clearTimeout(timerRef.current[id]);
    }
    setPeeking((prev) => ({ ...prev, [id]: true }));
    if (!hideAudio) {
      const audio = resolveStudyAudio(
        atlas,
        studyMode,
        w,
        sentences?.[w.id]?.[0] || "",
        accent,
      );
      void play(audio.url, audio.text, audio.accent);
    }
    timerRef.current[id] = window.setTimeout(() => {
      setPeeking((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      delete timerRef.current[id];
    }, 1000);
  };

  const peekIpa = (w: WordRef, e: React.SyntheticEvent) => {
    e.stopPropagation();
    const id = w.id;
    if (timerIpaRef.current[id]) {
      window.clearTimeout(timerIpaRef.current[id]);
    }
    setPeekingIpa((prev) => ({ ...prev, [id]: true }));
    const audio = resolveStudyAudio(
      atlas,
      studyMode,
      w,
      sentences?.[w.id]?.[0] || "",
      accent,
    );
    void play(audio.url, audio.text, audio.accent);
    timerIpaRef.current[id] = window.setTimeout(() => {
      setPeekingIpa((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      delete timerIpaRef.current[id];
    }, 1200);
  };

  useMountEffect(() => {
    const timers = timerRef.current;
    const ipaTimers = timerIpaRef.current;
    const artTimers = timerArtRef.current;
    return () => {
      Object.values(timers).forEach((t) => window.clearTimeout(t));
      Object.values(ipaTimers).forEach((t) => window.clearTimeout(t));
      Object.values(artTimers).forEach((t) => window.clearTimeout(t));
    };
  });

  return (
    <div ref={box} className="vlist" style={{ height: items.length * rowH }}>
      {items.slice(a, b).map((w, i) => {
        const card = cards[w.id];
        const isPeeking = !!peeking[w.id];
        const isPeekingIpa = !!peekingIpa[w.id];
        const isPeekingArt = !!peekingArt[w.id];
        const isTyping = typingId === w.id;
        const showWord = !hideWords || isPeeking;
        const showIpa = !hideWords || isPeeking || isPeekingIpa;
        const sentencePair = sentences?.[w.id];
        const sentenceEn = sentencePair?.[0] || "";
        const sentenceZh = sentencePair?.[1] || "";
        const target = isSentence ? (sentenceEn || w.word) : w.word;
        const wIrreg = !isSentence ? lookupCardIrregularVerb(w) : null;
        const stepExpected = wIrreg
          ? (irregStage === 0 ? w.word : irregStage === 1 ? wIrreg.v2 : wIrreg.v3)
          : target;
        const promptTarget = wIrreg ? primaryVerbForm(stepExpected) : target;
        const mem = atlasMemory[w.id];
        const isMemDone = !!mem && mem.due > now && !isTyping;
        const studyLabel = studyActionLabel(mem);
        const rowAudio = resolveStudyAudio(atlas, studyMode, w, sentenceEn, accent);
        const typingAudio = wIrreg && !isSuccess
          ? resolveVerbFormAudio(atlas, w, wIrreg, irregStage, accent)
          : rowAudio;
        const cueMeaning = isSentence
          ? (sentenceZh || w.zh)
          : stripLeadingPosPrefix(w.zh);

        let rowBody: React.ReactNode;
        if (isTyping) {
          rowBody = (
            <div
              className="row-inline-typing"
              onClick={(e) => {
                e.stopPropagation();
                typingInputRef.current?.focus();
              }}
            >
              <div
                className="row-typing-hint"
                title={
                  hideAudio
                    ? "Âm thanh tự động đang tắt — nhấp loa để nghe hé lộ"
                    : isSentence
                      ? "Nghe lại âm thanh câu để tự gõ"
                      : wIrreg && !isSuccess && irregStage > 0
                        ? `Nghe phát âm V${irregStage + 1}`
                        : "Nghe phát âm của từ vựng này"
                }
              >
                <span
                  className={`row-typing-audio-btn ${hideAudio ? "is-audio-muted" : ""}`}
                  role="button"
                  tabIndex={0}
                  data-audio-kind={typingAudio.kind}
                  data-audio-url={typingAudio.url ?? ""}
                  onClick={(e) => {
                    e.stopPropagation();
                    void play(typingAudio.url, typingAudio.text, typingAudio.accent);
                    typingInputRef.current?.focus();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.stopPropagation();
                      void play(typingAudio.url, typingAudio.text, typingAudio.accent);
                      typingInputRef.current?.focus();
                    }
                  }}
                  aria-label={
                    isSentence
                      ? "Nghe lại âm thanh câu"
                      : wIrreg && !isSuccess && irregStage > 0
                        ? `Nghe phát âm V${irregStage + 1}`
                        : "Nghe phát âm của từ vựng này"
                  }
                >
                  {hideAudio ? <VolumeX size={13} /> : <Volume2 size={13} />} <span>Nghe lại</span>
                </span>
                {!isSuccess && meaningCue && cueMeaning && (
                  <span className="row-typing-meaning-cue">{cueMeaning}</span>
                )}
                {isSuccess && (
                  <span className="row-typing-done" role="status">
                    ✓ Chính xác!
                  </span>
                )}
                {!isSuccess && wIrreg && (
                  <span className="tile-irreg-step is-active">
                    {irregStage === 0 ? "V1 · 1/3" : irregStage === 1 ? "V2 · 2/3" : "V3 · 3/3"}
                  </span>
                )}
                {!isSuccess && typingError && (
                  <span className="row-typing-error" role="status">
                    {typingError}
                  </span>
                )}
                {!isSuccess && !answerShown && (
                  <span
                    className="row-typing-reveal"
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      revealAnswer(w.id);
                    }}
                    title="Xem đáp án (tính 1 lần sai — sai quá 3 lần lùi mốc)"
                    aria-label="Xem đáp án"
                  >
                    Đáp án
                  </span>
                )}
              </div>
              <div
                ref={typingPromptRef}
                className={`row-typing-prompt ${answerShown || isSuccess ? "is-answer" : ""}`}
                lang="en"
              >
                {promptCells(isSuccess ? target : promptTarget, typedValue, answerShown || isSuccess).map((cell, k) => (
                  <span key={k} className={cell.cls}>
                    {cell.ch}
                  </span>
                ))}
              </div>
              {!isSuccess && (
                <input
                  ref={typingInputRef}
                  className="row-typing-input"
                  value={typedValue}
                  readOnly={answerShown}
                  onChange={(ev) => handleTypingChange(ev.target.value, target, w)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Escape") {
                      ev.stopPropagation();
                      closeTyping(w.id);
                    } else if (ev.key === "Enter") {
                      ev.preventDefault();
                      ev.stopPropagation();
                      handleTypingEnter(target, w);
                    }
                  }}
                  onClick={(ev) => ev.stopPropagation()}
                  autoFocus
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Gõ từ để luyện tập"
                />
              )}
              {isSuccess && (
                <div className="row-typing-followup" onClick={(e) => e.stopPropagation()}>
                  <TypingFollowup
                    wordRef={w}
                    studyMode={studyMode}
                    target={target}
                    grammarSentence={studyMode === "daily" ? sentenceEn : (drawnGrammar?.en || sentenceEn)}
                    mem={mem}
                    grammarSolved={grammarSolved}
                    grammarWrong={grammarWrong}
                    grammarSkipped={grammarSkipped}
                    requireGrammar={awaitingGrammarReview}
                    onPickGrammar={(choiceId, correctId) => pickGrammar(choiceId, correctId, w.id)}
                    onSkipGrammar={() => setGrammarSkipped(true)}
                    onCloseCard={() => closeTyping(w.id)}
                  />
                </div>
              )}
            </div>
          );
        } else if (isSentence) {
          rowBody = (
            <div className="row-body row-body-sentence">
              <span
                className={`row-sentence-en ${showWord ? (isPeeking ? "is-revealed" : "") : "is-masked"}`}
                lang="en"
                onClick={hideWords && !isPeeking ? (e) => peek(w, e) : undefined}
              >
                {showWord
                  ? (sentenceEn ? highlightHeadword(sentenceEn, w.word) : w.word)
                  : (sentenceEn ? sentenceEn.replace(/[a-zA-Z0-9 ]/g, "•") : "•••••••••••••••••••••••••••••••••••")}
              </span>
              <span
                className={`row-zh ${showWord ? (isPeeking ? "is-revealed" : "") : meaningCue ? "is-meaning-cue" : "is-masked"}`}
                onClick={hideWords && !isPeeking ? (e) => peek(w, e) : undefined}
              >
                {showWord || meaningCue ? (sentenceZh || w.zh) : "Chạm để xem & nghe 1s"}
              </span>
            </div>
          );
        } else {
          rowBody = (
            <div className="row-body">
              <span className="row-word-wrap">
                <span
                  className={`row-word ${showWord ? (isPeeking ? "is-revealed" : "") : "is-masked"}`}
                  lang="en"
                  onClick={hideWords && !isPeeking ? (e) => peek(w, e) : undefined}
                >
                  {showWord ? w.word : "••••••"}
                </span>
              </span>
              <span
                className={`row-ipa ipa ${showIpa ? (isPeeking || isPeekingIpa ? "is-revealed" : "") : "is-masked"}`}
                onClick={hideWords && !isPeeking && !isPeekingIpa ? (e) => peekIpa(w, e) : undefined}
              >
                {showIpa ? w.ipa : ""}
              </span>
              <span
                className={`row-zh ${showWord ? (isPeeking ? "is-revealed" : "") : meaningCue ? "is-meaning-cue" : "is-masked"}`}
                onClick={hideWords && !isPeeking ? (e) => peek(w, e) : undefined}
              >
                {showWord ? w.zh : meaningCue ? cueMeaning : "Chạm để xem 1s"}
              </span>
            </div>
          );
        }

        return (
          <div
            key={w.id}
            data-sentences-ready={isSentence && !sentences ? "0" : "1"}
            className={`row ${isMemDone ? "is-mem-done" : ""} ${isPeeking ? "is-peeking-row" : ""} ${isTyping ? "is-typing-row" : ""} ${isTyping && isSuccess ? "is-done-row" : ""}`}
            style={{ transform: `translateY(${(a + i) * rowH}px)` }}
            onClick={() => {
              if (isTyping) {
                typingInputRef.current?.focus();
                return;
              }
              onSelectWord(w.id);
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget || isTyping) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectWord(w.id);
              }
            }}
          >
            <div className="row-main">
              <Illustration
                src={atlas.img(w, "thumb")}
                word={w.word}
                topic={w.topic}
                className="row-art"
                veiled={hideArt && !isPeekingArt}
                veilHint="Xem 1s"
                onVeilClick={(e) => peekArt(w, e)}
              />
              {rowBody}
              <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                {hideWords && (
                  <>
                    <span
                      className={`row-peek-btn row-peek-audio-btn ${isPeekingIpa ? "is-peeking-audio" : ""} ${hideAudio ? "is-audio-muted" : ""}`}
                      role="button"
                      tabIndex={0}
                      data-audio-kind={rowAudio.kind}
                      data-audio-url={rowAudio.url ?? ""}
                      onClick={(e) => peekIpa(w, e)}
                      title={
                        hideAudio
                          ? "Âm thanh đang tắt — nhấp để nghe hé lộ"
                          : isSentence
                            ? "Nghe phát âm câu (không hiện chữ)"
                            : "Nghe phát âm từ & xem phiên âm"
                      }
                      aria-label={isSentence ? "Nghe phát âm câu" : "Nghe phát âm từ & xem phiên âm"}
                    >
                      {hideAudio ? <VolumeX size={15} /> : <Volume2 size={15} />}
                    </span>
                    <span
                      className={`row-peek-btn ${isPeeking ? "is-peeking" : ""}`}
                      role="button"
                      tabIndex={0}
                      onClick={(e) => peek(w, e)}
                      title="Hé lộ toàn bộ 1s"
                    >
                      <Eye size={15} />
                    </span>
                  </>
                )}
                <span
                  className={`row-peek-btn row-typing-btn ${isTyping ? "is-typing-on" : ""} ${studyLabel === "Ôn tập" ? "is-review-btn" : ""}`}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => toggleTyping(w, e)}
                  title={
                    isTyping
                      ? "Tắt luyện gõ"
                      : isSentence
                        ? `${studyLabel} câu này (gõ ẩn chữ)`
                        : `${studyLabel} từ này (nghe phát âm & gõ ẩn chữ)`
                  }
                  aria-label={isSentence ? `${studyLabel} câu này` : `${studyLabel} từ này`}
                >
                  {studyLabel}
                </span>
                <span
                  className={`row-dot ${card ? (card.st === 2 && card.s >= 21 ? "is-mastered" : "is-learning") : ""}`}
                />
                <Speak
                  url={rowAudio.url}
                  text={rowAudio.text}
                  accent={rowAudio.accent}
                  size="sm"
                />
              </div>
            </div>
            <CardFreqRail mem={mem} now={now} compact onSetStage={(lvl) => onSetStage(w.id, lvl)} />
          </div>
        );
      })}
    </div>
  );
}

