import { play } from "../lib/audio";

export const MILESTONE_AUDIO_PATH = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/audio/bac-ho-10-chu.mp3`;

const MILESTONE_FALLBACK_TEXT =
  "Một ngày 10 chữ, mười ngày 100 chữ, một tháng là 300 chữ, một năm là… khá rồi đấy. Có chí thôi, làm được.";

/** Auto-play Uncle Ho's archival 10-word milestone clip directly without rendering any popup banner. */
export function playMilestoneAudio() {
  return play(MILESTONE_AUDIO_PATH, MILESTONE_FALLBACK_TEXT, "uk");
}
