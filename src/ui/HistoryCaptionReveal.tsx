import { useEffect, useState } from "react";
import { loadHistoryEvents, type HistoryEventNote } from "../lib/historyEvents";

/** Shown strictly AFTER a word is learned/completed so date-only recall stays unspoiled. */
export function HistoryCaptionReveal({ wordId }: { wordId: string }) {
  const [note, setNote] = useState<HistoryEventNote | null>(null);

  useEffect(() => {
    let alive = true;
    void loadHistoryEvents().then((map) => {
      if (alive) setNote(map[wordId] ?? null);
    });
    return () => {
      alive = false;
    };
  }, [wordId]);

  if (!note) return null;
  const safeUrl = note.sourceUrl.startsWith("https://") ? note.sourceUrl : null;
  const kindLabel =
    note.photoKind === "relic"
      ? "Hiện vật thật"
      : note.photoKind === "memorial"
        ? "Di tích & tượng đài thật"
        : null;
  return (
    <details
      className="history-caption-reveal"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <summary className="history-caption-summary">
        <strong>{note.date}</strong> · {note.short || note.caption}{" "}
        <span className="history-caption-toggle">
          <span className="when-closed">Chi tiết ▾</span>
          <span className="when-open">Thu gọn ▴</span>
        </span>
      </summary>
      <div className="history-caption-detail">
        {kindLabel && (
          <p className="history-caption-line">
            <span className="history-caption-kind">
              {kindLabel}
              {note.photoDate ? ` · ảnh chụp ${note.photoDate}` : ""}
            </span>
          </p>
        )}
        <p className="history-caption-line">
          <strong>Sự kiện:</strong> {note.caption}
        </p>
        {note.why && (
          <p className="history-caption-line history-caption-why">
            <strong>Vì sao diễn ra:</strong> {note.why}
          </p>
        )}
        <p className="history-caption-line history-caption-meta">
          {note.sourceNote ? `${note.sourceNote} · ` : ""}
          {note.license}
          {safeUrl && (
            <>
              {" · "}
              <a href={safeUrl} target="_blank" rel="noreferrer noopener">
                Nguồn ↗
              </a>
            </>
          )}
        </p>
      </div>
    </details>
  );
}
