import type { Atlas, WordRef } from "../atlas/types";
import { primaryVerbForm, verbFormCandidates } from "./irregularVerbs";

export type StudyMode = "word" | "daily" | "ielts";
export type VerbStage = 0 | 1 | 2;

export interface StudyAudioTarget {
  url: string | null;
  text: string;
  accent: "uk" | "us";
  kind: "ex" | "ex2" | "word" | "irreg-v2" | "irreg-v3";
}

/** Return accurate TTS text for an irregular verb column (handling `read` V2/V3 `/red/` and slash variants). */
export function verbSpokenText(form: string, stage: VerbStage): string {
  const candidates = verbFormCandidates(form);
  if (stage > 0 && primaryVerbForm(form).toLowerCase() === "read") {
    return "red";
  }
  return candidates.length > 0 ? candidates.join(", ") : form.trim();
}

/** Resolve audio target for V1 (recorded atlas mp3) or V2/V3 (device TTS with accurate form text). */
export function resolveVerbFormAudio(
  atlas: Pick<Atlas, "audio">,
  w: WordRef,
  irreg: { v1: string; v2: string; v3: string },
  stage: VerbStage,
  accent: "uk" | "us",
): StudyAudioTarget {
  if (stage === 0) {
    return { url: atlas.audio(w, accent), text: w.word, accent, kind: "word" };
  }
  if (stage === 1) {
    return { url: null, text: verbSpokenText(irreg.v2, 1), accent, kind: "irreg-v2" };
  }
  return { url: null, text: verbSpokenText(irreg.v3, 2), accent, kind: "irreg-v3" };
}

export function resolveStudyAudio(
  atlas: Pick<Atlas, "audio">,
  studyMode: StudyMode,
  w: WordRef,
  sentenceEn: string,
  accent: "uk" | "us",
): StudyAudioTarget {
  if (studyMode === "word") {
    return { url: atlas.audio(w, accent), text: w.word, accent, kind: "word" };
  }
  if (studyMode === "ielts") {
    return { url: atlas.audio(w, "ex2"), text: sentenceEn || w.word, accent: "uk", kind: "ex2" };
  }
  const dailyUrl = atlas.audio(w, "ex");
  if (dailyUrl) {
    return { url: dailyUrl, text: sentenceEn || w.word, accent: "uk", kind: "ex" };
  }
  return { url: atlas.audio(w, accent), text: w.word, accent, kind: "word" };
}

