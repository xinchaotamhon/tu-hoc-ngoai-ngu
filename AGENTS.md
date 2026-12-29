# AGENTS.md — Word Atlas (Vietnamese Edition)

Concise engineering guide for coding agents working in **Word Atlas (`xinchaotamhon/tu-hoc-ngoai-ngu`)**, branch `main`, deployed via GitHub Pages at `https://xinchaotamhon.github.io/tu-hoc-ngoai-ngu/`.

## 1. Product Purpose & Core Invariants

- **Goal:** Browser-based local-first IELTS vocabulary trainer covering 7,298 words with illustrations, UK/US audio, daily & IELTS example sentences, active-recall typing cards, daily goals (word count / time), and FSRS spaced repetition. Runs fully offline with no shared API keys.
- **Active Recall First:**
  - Hide word spelling and Vietnamese meaning by default; clicking the eye peek reveals for **1,000 ms** with UK audio; clicking the speaker reveals IPA only without exposing spelling.
  - **Never leak the target spelling while typing:** `promptCells(target, typed, revealed)` (`src/lib/typing.ts`) reveals correct characters as typed, marks wrong keystrokes in red, and masks remaining positions with `·`. Upon completing the full target (`isSuccess`), show the completed word/sentence in place without redundant helper text.
  - Keep `Settings.hideArt` independent from word masking.
- **Layout Trap:** Every `Sheet` must render via `createPortal(..., document.body)` because `.page` `transform` breaks `position: fixed`. In UI tests, verify `getBoundingClientRect()` against `innerHeight` / card bounds (do not rely on `isVisible()` alone).
- **Versioning & Sync:** Use `version.json` (`buildId`) and hashed `dist/assets/` bundles as the source of truth (do not rely on legacy `?v=N` cache-busting query strings).
- **User Copy:** Keep learner-facing UI crisp, natural Vietnamese without exposing internal developer jargon.

## 2. WebKit / Safari iOS Compatibility Rules

1. **No** regex negative lookbehind `(?<!...)` (causes `SyntaxError` on iOS < 16.4).
2. **No** Service Worker auto-`location.reload()` on `controllerchange` (causes infinite reload loops on Safari iOS).
3. All audio playback must originate from a direct user gesture (`click` / `touchend`).

## 3. Testing & Release

```bash
# 1. TypeScript type-check
pnpm exec tsc --noEmit
# 2. Unit tests + atlas integrity check
pnpm test
# (or: node --import tsx --test src/**/*.test.ts && node scripts/check-atlas.mjs)
# 3. Build for GitHub Pages base path before publishing
ATLAS_BASE='/tu-hoc-ngoai-ngu/' node node_modules/vite/bin/vite.js build --outDir dist-pages
# Remove dist-pages/ before git add (avoid committing >700 MB into the repo)
```

- When only `src/` changes and `public/` is unchanged, clear `dist/assets` and run a fast rebuild with `{ build: { copyPublicDir: false, emptyOutDir: false } }` (~4s instead of ~6 min copying `public/`).
- Automated UI smoke check after build: `node scripts/ui-check.mjs --serve` (dismiss `.onboard .btn-xl` before clicking cards).
- **GitHub Pages Size Limit:** Repo and published site are near the 1 GB limit (~700+ MB images & audio) — do not add large media or model assets into `public/`.
