#!/usr/bin/env node
/**
 * Render the Vietnamese social preview card (og-card.jpg) and README banner (banner.jpg)
 * matching the Lịch Bloc Đông Hồ visual identity of Tự học Ngoại ngữ.
 *
 *   node scripts/render-cards.mjs [--with-mosaic] [--with-icon] [--app http://localhost:5188/]
 *
 * Set CHROME_PATH to use a specific Chromium/Chrome executable.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const appArg = args.indexOf("--app");
const app = appArg >= 0 ? args[appArg + 1] : null;
const withMosaic = args.includes("--with-mosaic");
const withIcon = args.includes("--with-icon");

const index = JSON.parse(fs.readFileSync(path.join(root, "public/atlas/index.json"), "utf8"));
const wordCount = index.count.toLocaleString("vi-VN");

const fontDir = path.join(root, "node_modules/@fontsource-variable/fraunces/files");
const fontUrl = (name) => pathToFileURL(path.join(fontDir, name)).href;
const assetUrl = (rel) => pathToFileURL(path.join(root, rel)).href;

const logoSvg = assetUrl("public/favicon.svg");
const studyPhoto = assetUrl("public/brand/hcm-study-1.jpg");
const thumb = (id) => assetUrl(path.join("public/atlas/thumb", `${id}.webp`));

const fontFaces = `
@font-face {
  font-family: "Fraunces";
  font-style: normal;
  font-weight: 100 900;
  font-display: block;
  src: url("${fontUrl("fraunces-vietnamese-opsz-normal.woff2")}") format("woff2");
  unicode-range: U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB;
}
@font-face {
  font-family: "Fraunces";
  font-style: normal;
  font-weight: 100 900;
  font-display: block;
  src: url("${fontUrl("fraunces-latin-opsz-normal.woff2")}") format("woff2");
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
@font-face {
  font-family: "Fraunces";
  font-style: italic;
  font-weight: 100 900;
  font-display: block;
  src: url("${fontUrl("fraunces-vietnamese-opsz-italic.woff2")}") format("woff2");
  unicode-range: U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB;
}
@font-face {
  font-family: "Fraunces";
  font-style: italic;
  font-weight: 100 900;
  font-display: block;
  src: url("${fontUrl("fraunces-latin-opsz-italic.woff2")}") format("woff2");
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
`;

function brandCard({ width, height, headlineSize, photoWidth, paddingX, gap }) {
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<style>
${fontFaces}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: ${width}px;
  height: ${height}px;
  overflow: hidden;
  position: relative;
  background: #EFE3C6;
  color: #1E1913;
  font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
}
/* Crisp Lịch Bloc Đông Hồ double woodblock border */
.frame-outer {
  position: absolute;
  inset: 20px;
  border: 2px solid #1E1913;
  pointer-events: none;
}
.frame-inner {
  position: absolute;
  inset: 26px;
  border: 1px solid rgba(30, 25, 19, 0.28);
  pointer-events: none;
}
.accent-bar {
  position: absolute;
  top: 20px;
  left: 20px;
  right: 20px;
  height: 6px;
  background: #9B2219;
}
.wrap {
  position: relative;
  width: 100%;
  height: 100%;
  padding: 56px ${paddingX}px 48px ${paddingX}px;
  display: grid;
  grid-template-columns: 1fr ${photoWidth + 32}px;
  gap: ${gap}px;
  align-items: center;
}
.left {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 24px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 16px;
}
.brand-mark {
  width: 60px;
  height: 60px;
  display: grid;
  place-items: center;
  background: #FAF3E1;
  border: 2px solid #1E1913;
  border-radius: 2px;
  flex-shrink: 0;
}
.brand-mark img {
  width: 50px;
  height: 50px;
  display: block;
}
.brand-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.brand-name {
  font-family: "Fraunces", Georgia, serif;
  font-size: 30px;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.015em;
  color: #1E1913;
}
.brand-sub {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #831B13;
}
h1 {
  font-family: "Fraunces", Georgia, serif;
  font-variation-settings: "opsz" 96;
  font-size: ${headlineSize}px;
  font-weight: 650;
  line-height: 1.08;
  letter-spacing: -0.02em;
  color: #1E1913;
}
h1 em {
  font-style: italic;
  font-weight: 600;
  color: #9B2219;
}
.sub {
  font-size: 21px;
  line-height: 1.48;
  color: #4A3F32;
  max-width: 660px;
}
.stamps {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 2px;
}
.stamps span {
  padding: 7px 14px;
  background: #FAF3E1;
  border: 1.5px solid #1E1913;
  border-radius: 2px;
  font-size: 15px;
  font-weight: 650;
  color: #1E1913;
  letter-spacing: 0.01em;
}
.stamps span.seal {
  background: #9B2219;
  border-color: #9B2219;
  color: #FAF3E1;
}
.url {
  margin-top: 6px;
  font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  font-size: 14px;
  color: #5B4E3D;
  letter-spacing: 0.02em;
}
/* Right woodblock photo plate: zero overlays on top of the subject */
.plate {
  width: ${photoWidth + 32}px;
  padding: 14px 14px 18px 14px;
  background: #FAF3E1;
  border: 2px solid #1E1913;
  border-radius: 2px;
  box-shadow: 8px 8px 0 #1E1913;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.plate-img {
  width: ${photoWidth}px;
  height: ${Math.round((photoWidth * 2) / 3)}px;
  overflow: hidden;
  border: 1.5px solid #1E1913;
  background: #E8D5B2;
}
.plate-img img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center top;
  display: block;
}
.plate-cap {
  border-top: 1px solid rgba(30, 25, 19, 0.22);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.plate-quote {
  font-family: "Fraunces", Georgia, serif;
  font-style: italic;
  font-size: 16.5px;
  line-height: 1.35;
  color: #1E1913;
}
.plate-src {
  font-size: 12.5px;
  font-weight: 600;
  color: #766754;
  letter-spacing: 0.02em;
}
</style>
</head>
<body>
  <div class="accent-bar"></div>
  <div class="frame-outer"></div>
  <div class="frame-inner"></div>
  <main class="wrap">
    <section class="left">
      <div class="brand">
        <span class="brand-mark"><img src="${logoSvg}" alt=""></span>
        <span class="brand-text">
          <span class="brand-name">Tự học Ngoại ngữ</span>
          <span class="brand-sub">Tiếng Anh · Offline</span>
        </span>
      </div>
      <h1>Mỗi từ một ngữ cảnh,<br><em>ghép câu bật phản xạ.</em></h1>
      <p class="sub">${wordCount} từ vựng với hình minh họa, phát âm Anh/Mỹ,<br>lịch ôn FSRS và luyện đặt câu.</p>
      <div class="stamps">
        <span class="seal">10 từ mỗi ngày</span>
        <span>Chạy offline</span>
        <span>Miễn phí · không tài khoản</span>
      </div>
      <div class="url">xinchaotamhon.github.io/tu-hoc-ngoai-ngu</div>
    </section>
    <figure class="plate">
      <div class="plate-img"><img src="${studyPhoto}" alt="Bác Hồ tự học và ghi chép"></div>
      <figcaption class="plate-cap">
        <span class="plate-quote">“Một ngày 10 chữ, mười ngày 100 chữ…”</span>
        <span class="plate-src">Lấy tự học làm cốt · Học với hành đi đôi</span>
      </figcaption>
    </figure>
  </main>
</body>
</html>`;
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  return candidates.find((p) => fs.existsSync(p));
}

const exe = findChrome();
const browser = await chromium.launch(exe ? { executablePath: exe } : {});

const shot = async (html, w, h, out, { type = "jpeg", scale = 1, quality = 90 } = {}) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  const tmp = path.join(root, ".local", "render-card.html");
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  fs.writeFileSync(tmp, html, "utf8");
  await page.goto(pathToFileURL(tmp).href, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out, type, quality: type === "jpeg" ? quality : undefined });
  await page.close();
  fs.rmSync(tmp, { force: true });
  console.log("wrote", path.relative(root, out), `(${w * scale}x${h * scale})`);
};

await shot(
  brandCard({ width: 1200, height: 630, headlineSize: 54, photoWidth: 420, paddingX: 64, gap: 48 }),
  1200,
  630,
  path.join(root, "public/brand/og-card.jpg"),
  { type: "jpeg", scale: 1, quality: 90 },
);

await shot(
  brandCard({ width: 1600, height: 720, headlineSize: 66, photoWidth: 540, paddingX: 88, gap: 68 }),
  1600,
  720,
  path.join(root, "docs/assets/banner.jpg"),
  { type: "jpeg", scale: 1, quality: 90 },
);

if (withIcon) {
  await shot(
    `<!doctype html><html><body style="margin:0;width:512px;height:512px;background:#14283C;display:grid;place-items:center"><img src="${logoSvg}" style="width:360px;height:360px;filter:brightness(0) invert(0.95) sepia(0.08)"></body></html>`,
    512,
    512,
    path.join(root, "public/icon-512.png"),
    { type: "png", scale: 1 },
  );
}

if (withMosaic) {
  const illustrated = index.words.filter((w) => w[6] & 1);
  const pick = (n, seed = 3) => {
    const out = [];
    const step = Math.max(1, Math.floor(illustrated.length / n));
    for (let i = 0; out.length < n && i < illustrated.length; i++) out.push(illustrated[(i * step + seed) % illustrated.length]);
    return out;
  };
  const wall = pick(12 * 6, 3);
  await shot(
    `<!doctype html><html><head><meta charset="utf-8"><style>${fontFaces}*{box-sizing:border-box;margin:0}body{width:1600px;height:820px;padding:24px;overflow:hidden;background:#EFE3C6}.mosaic{display:grid;gap:10px;grid-template-columns:repeat(12,1fr);grid-auto-rows:120px}.mosaic figure{position:relative;border-radius:2px;overflow:hidden;border:1.5px solid #1E1913;background:#FAF3E1}.mosaic img{width:100%;height:100%;object-fit:cover;display:block}.mosaic figcaption{position:absolute;left:8px;bottom:6px;color:#fff;font:600 14px "Fraunces",Georgia,serif;text-shadow:0 1px 6px rgba(0,0,0,.7)}</style></head><body><div class="mosaic">${wall.map((w) => `<figure><img src="${thumb(w[0])}"><figcaption>${w[1]}</figcaption></figure>`).join("")}</div></body></html>`,
    1600,
    820,
    path.join(root, "docs/assets/mosaic.jpg"),
    { type: "jpeg", scale: 1, quality: 88 },
  );
}

if (app) {
  const views = [
    ["today-desktop", "#/", 1440, 900],
    ["atlas-desktop", "#/atlas", 1440, 900],
    ["today-mobile", "#/", 390, 844],
    ["atlas-mobile", "#/atlas", 390, 844],
  ];
  for (const [name, hash, w, h] of views) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: "light" });
    const page = await ctx.newPage();
    await page.addInitScript(() => localStorage.setItem("word-atlas:settings", JSON.stringify({ onboarded: true, startLevel: 2, splash: false })));
    await page.goto(new URL(hash, app).href, { waitUntil: "networkidle" });
    await page.waitForTimeout(1600);
    await page.screenshot({ path: path.join(root, `docs/assets/${name}.jpg`), type: "jpeg", quality: 86 });
    await ctx.close();
    console.log("wrote", `docs/assets/${name}.jpg`);
  }
}

await browser.close();
