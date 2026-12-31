# Third-Party Notices — Tự học Ngoại ngữ (`tu_hoc_ngoai_ngu`)

Source code and UI design for **Tự học Ngoại ngữ** are licensed under the **MIT License** ([LICENSE](LICENSE)). The baseline 7,298-entry vocabulary corpus, illustrations, and recordings originate from [designfuchen/word-atlas](https://github.com/designfuchen/word-atlas) under [Creative Commons Attribution 4.0 International (CC BY 4.0)](CONTENT_LICENSE.md).

## Bundled Runtime Assets & Dependencies

| Component | Source / Pin | License | Role |
| --- | --- | --- | --- |
| **designfuchen/word-atlas** (baseline dataset origin) | `CC BY 4.0` (data/audio/illustrations) / `MIT` (base logic) | MIT / CC BY 4.0 | Baseline vocabulary corpus, audio recordings & baseline illustrations |
| **Fraunces** typeface | `@fontsource-variable/fraunces` (`^5.3.0`) | SIL Open Font License 1.1 (`OFL-1.1`) | Editorial display typography |
| **Portable UI Font & Icon Kit** (`khung/`) | `khung/NOTICE-KHUNG-GIAO-DIEN.txt` (`R3Inter`, `R3Serif`, `R3Mono`, Lucide SVGs) | `OFL-1.1` / `ISC` | Offline portable typography & monochrome UI kit |
| **React & React DOM** (`19.2.0`) | `package.json` | MIT | Web UI framework |
| **Lucide Icons** (`lucide-react` `^0.468.0`) | `package.json` | ISC | Monochrome UI icons |
| **ts-fsrs** (`^5.4.2`) | `package.json` | MIT | FSRS spaced-repetition scheduler |
| **Trystero** (`0.27.0`) | `package.json` *(legacy dependency; Arena UI removed)* | MIT | Retained unused in `package.json` pending cleanup |
| **Node.js / Vite / TypeScript** | Build & dev toolchain | MIT / Apache-2.0 | Compilation, bundling, and verification checks |
| **Archival study photos `hcm-study-1.jpg`, `hcm-study-2.jpg`, `hcm-study-3.jpg`** | `hochiminh.vn` archival galleries (`Bac-Ho-viet-tho-tai-phu-CT.jpg`, `HCM-114.jpg`, `HCM-97.jpg`; resized & cropped locally to `750×500` `3:2`, no watermark) | State archival press source (verify redistribution licence before commercial use) | Historical home-page illustration (*Bác Hồ writing & studying manuscripts*) |
| **Archival audio excerpt `public/audio/bac-ho-10-chu.mp3` (`0–14s`)** | VTV (`https://vtv.vn/video/bac-ho-hoc-ngoai-ngu-438996.htm`, `19/05/2020`, `0:00–0:14`, unedited archival voice + hall applause) | Broadcast archival source (NOT MIT / NOT CC BY 4.0; verify redistribution licence before commercial use) | Daily 10-new-word milestone audio reward |
| **Vietnamese history card images (`public/atlas/history-events.json`, 122 entries)** | Wikimedia Commons (`116` VN-primary + `6` tied directly to major VN events: `shoot`, `airplane`, `treaty`, `demonstration`, `cheer`, `helicopter`; `105` archival + `2` real museum relics + `15` real memorial/grave/statue/landmark photos; styled locally as sepia 35mm + exact `DD/MM/YYYY` / day-range badge) | **Public domain** (`54` entries), **`CC BY-SA 3.0 de`** (`49` Bundesarchiv entries), **`CC BY-SA 3.0 nl`** (`2` ANEFO entries), **`CC0`** (`2` ANEFO entries: `demonstration`, `ambassador`), **`CC BY-SA 3.0`** (`6`: `grave`, `arch`, `cottage`, `fort`, `bridge`, `tunnel`), **`CC BY-SA 4.0`** (`2`: `statue`, `bronze`), **`CC BY 3.0`** (`1`: `tomb`), **`CC BY 4.0`** (`3`: `sculpture`, `railway`, `palace`), & **`CC BY 2.0`** (`3`: `tower`, `temple`, `house`); exact URLs & licences in `history-events.json` | Chronological Vietnamese history card illustrations (`1866–1990`) with compact post-pass event + cause notes |

*(Note: browser Whisper ASR bundles previously stored under `public/asr/` and the Arena UI have been removed from the active app.)*
