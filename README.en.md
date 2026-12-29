# Tự học Ngoại ngữ (Self-Study Foreign Languages)

**An offline-first Vietnamese English-learning web app: 7,298 vocabulary entries, 17 core grammar patterns, 156 irregular verbs (`V1–V2–V3`), conveyor quick review, and spaced-repetition memory scheduling.**

Live site: https://xinchaotamhon.github.io/tu-hoc-ngoai-ngu/

[![Code: MIT](https://img.shields.io/badge/Code-MIT-17283B?style=flat-square)](LICENSE)
[![Dataset: CC BY 4.0](https://img.shields.io/badge/Dataset-CC_BY_4.0-AD5038?style=flat-square)](CONTENT_LICENSE.md)
[![Dataset Origin: designfuchen/word-atlas](https://img.shields.io/badge/Dataset_Origin-word--atlas-17283B?style=flat-square&logo=github)](https://github.com/designfuchen/word-atlas)

---

## Overview & Attribution

Built for distraction-free daily self-study without accounts, tracking, or bundled API keys. Application source code and UI are licensed under the **MIT License** ([LICENSE](LICENSE)). The underlying 7,298-entry vocabulary dataset, recordings, and baseline illustrations originate from [designfuchen/word-atlas](https://github.com/designfuchen/word-atlas) under **CC BY 4.0** ([CONTENT_LICENSE.md](CONTENT_LICENSE.md)), localized and adapted into Vietnamese.

## Core Tabs & Features

- **`Tiến độ` (`#/`):** Daily new-word count, streak, 7-day cadence chart, due-review overview, learning quotes, and collapsible Settings / JSON Backup / optional 2-device sync.
- **`Học và làm` (`#/atlas`):**
  - 5 study views: `Từ vựng` (7,298), `Câu Hàng ngày` (7,298 daily sentences with native `audio/ex/`), `Ngữ cảnh IELTS` (7,298 IELTS sentences; 1,011 recorded `audio/ex2/`, remaining fallback to device speech synthesis), `17 Mẫu Ngữ pháp`, and `Bất quy tắc V1–V2–V3` (156 irregular verbs).
  - 4 active-recall cue modes: default, image-only, audio-only, and meaning-only.
  - **Conveyor Quick Review (`Ôn tập nhanh`):** configurable `3s / 5s / 7s` think-time timer before the first keystroke; pauses automatically while typing; unanswered cards requeue to the back without punishing FSRS/card-memory intervals.
  - **No-spoiler inline typing:** isolates wrong characters without revealing target letters, followed by Meaning + IPA, 3-option POS check, 3-option grammar check (mandatory on daily-sentence reviews), and sequential `V1 → V2 → V3` typing with per-form pronunciation for irregular verbs.
  - **Mode-accurate audio:** word mode always plays the isolated word (`audio/uk|us/<id>.mp3`); daily and IELTS modes play sentence audio.
  - **WebKit / iOS Safari safe:** zero regex negative lookbehind, zero Service Worker `controllerchange` reload loop, gesture-gated audio only.

## Local Development & Verification

Requires **Node.js >= 20**.

```bash
git clone https://github.com/xinchaotamhon/tu-hoc-ngoai-ngu.git
cd tu-hoc-ngoai-ngu
npm install   # or pnpm install
npm run dev   # http://localhost:5188
```

Verification commands:

```bash
npx tsc --noEmit
node --import tsx --test "src/**/*.test.ts"
node scripts/check-atlas.mjs
node scripts/check-docs.mjs
npm run build && node scripts/ui-check.mjs --serve
```

Vietnamese documentation: [README.md](README.md) · Engineering notes: [AGENTS.md](AGENTS.md).
