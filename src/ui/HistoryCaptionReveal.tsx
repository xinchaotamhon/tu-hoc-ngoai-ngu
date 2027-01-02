import { useEffect, useState } from "react";
import { loadHistoryEvents, type HistoryEventNote } from "../lib/historyEvents";

/** Shown after a word is learned/completed, or inside word detail/intro cards where the word is already visible. */
export function HistoryCaptionReveal({
  wordId,
  defaultOpen = false,
  className,
  onToggleOpen,
}: {
  wordId: string;
  defaultOpen?: boolean;
  className?: string;
  onToggleOpen?: (open: boolean) => void;
}) {
  const [note, setNote] = useState<HistoryEventNote | null>(null);
  const [isOpen, setIsOpen] = useState(defaultOpen);

  useEffect(() => {
    setIsOpen(defaultOpen);
  }, [wordId, defaultOpen]);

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
  const modernYear =
    note.photoKind !== "archival" && note.photoDate && /\d{4}$/.test(note.photoDate.trim())
      ? note.photoDate.trim().slice(-4)
      : null;
  const cls = className ? `history-caption-reveal ${className}` : "history-caption-reveal";
  return (
    <details
      className={cls}
      open={isOpen}
      onToggle={(e) => {
        const next = e.currentTarget.open;
        setIsOpen(next);
        onToggleOpen?.(next);
      }}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <summary className="history-caption-summary">
        <strong>{note.date}</strong>
        {modernYear && <span className="history-caption-modern-yr"> (ảnh {modernYear})</span>} ·{" "}
        {note.short || note.caption}{" "}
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
          <strong>Truy nguồn:</strong>{" "}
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
