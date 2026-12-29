import { play } from "../lib/audio";

export const MILESTONE_AUDIO_PATH = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/audio/bac-ho-10-chu.mp3`;

export const MILESTONE_QUOTE = {
  text: "“Một ngày 10 chữ, mười ngày 100 chữ, một tháng là 300 chữ, một năm là… khá rồi đấy. Có chí thôi, làm được.”",
  src: "Bản ghi âm tư liệu — VTV (vtv.vn, 19/05/2020, mã 438996, 0:00–0:14)",
} as const;

export function playMilestoneAudio() {
  return play(MILESTONE_AUDIO_PATH, MILESTONE_QUOTE.text, "uk");
}

export function MilestoneBanner({
  milestone,
  onDismiss,
}: {
  milestone: number;
  onDismiss: () => void;
}) {
  return (
    <div className="quick-milestone" role="status">
      <div className="quick-milestone-head">
        <strong>Mốc {milestone} từ mới hôm nay</strong>
        <div className="quick-milestone-actions">
          <button
            type="button"
            className="quick-link-btn"
            onClick={() => void playMilestoneAudio()}
          >
            Nghe lại
          </button>
          <button type="button" className="quick-link-btn" onClick={onDismiss}>
            Ẩn
          </button>
        </div>
      </div>
      <blockquote className="quick-milestone-quote">{MILESTONE_QUOTE.text}</blockquote>
      <p className="quick-milestone-src">{MILESTONE_QUOTE.src}</p>
    </div>
  );
}
