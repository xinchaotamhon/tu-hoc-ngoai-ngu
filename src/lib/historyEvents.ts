export type HistoryPhotoKind = "archival" | "relic" | "memorial";

export interface HistoryEventNote {
  eventId: string;
  date: string;
  short?: string;
  caption: string;
  why?: string;
  sourceNote?: string;
  photoKind?: HistoryPhotoKind;
  photoDate?: string;
  license: string;
  sourceUrl: string;
}

export type HistoryEventMap = Record<string, HistoryEventNote>;

let cache: HistoryEventMap | null = null;
let inflight: Promise<HistoryEventMap> | null = null;

/** Load static post-pass historical captions lazily (zero runtime API calls). */
export function loadHistoryEvents(): Promise<HistoryEventMap> {
  if (cache) return Promise.resolve(cache);
  if (inflight) return inflight;
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const pending: Promise<HistoryEventMap> = fetch(`${base}/atlas/history-events.json`)
    .then((r) => (r.ok ? (r.json() as Promise<unknown>) : {}))
    .catch(() => ({}))
    .then((data) => {
      const safe: HistoryEventMap =
        data && typeof data === "object" && !Array.isArray(data) ? (data as HistoryEventMap) : {};
      cache = safe;
      inflight = null;
      return safe;
    });
  inflight = pending;
  return pending;
}

export function getHistoryEventCached(wordId: string): HistoryEventNote | null {
  return cache?.[wordId] ?? null;
}
