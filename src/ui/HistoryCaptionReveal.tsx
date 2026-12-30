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
  return (
    <div className="history-caption-reveal">
      <p className="history-caption-line">
        <strong>{note.date} · Sự kiện:</strong> {note.caption}
      </p>
      {note.why && (
        <p className="history-caption-line history-caption-why">
          <strong>Vì sao diễn ra:</strong> {note.why}
        </p>
      )}
    </div>
  );
}
