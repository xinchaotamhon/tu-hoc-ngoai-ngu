#!/usr/bin/env node
/**
 * Answer the question the owner had to answer twice with a screenshot: does the inline
 * typing card ever print the answer, and does everything still fit inside the card?
 *
 * It drives a real Chrome against a served build (default `ban_do_tieng_anh.cmd`, i.e.
 * http://localhost:5188) and checks the promise the feature makes:
 *
 *   1. opening the card shows length and punctuation only, never a letter of the target;
 *   2. a wrong keystroke shows the learner's own letter, not the expected one;
 *   3. finishing shows the typed target directly without redundant "Đúng N ký tự." / "Xem từ" / "Xem câu" chrome;
 *   4. "Đáp án" stays available before finishing as the explicit reveal path;
 *   5. nothing the card draws is outside the card, and the "Chính xác" tick is visible.
 *
 * Usage: node scripts/ui-check.mjs [--url <url>] [--browser chrome|msedge] [--quiet]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const require = createRequire(`${root}/package.json`);
const { chromium } = require("playwright");

const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const url = argOf("--url", "http://localhost:5188");
const channel = argOf("--browser", "chrome");
const quiet = argv.includes("--quiet");

const SENTENCES = JSON.parse(
  fs.readFileSync(path.join(root, "public/atlas/sentences-daily.json"), "utf8"),
);
const SENTENCE_WORD = "cathedral";
const SENTENCE = SENTENCES[SENTENCE_WORD][0];
const SENTENCE_VI = SENTENCES[SENTENCE_WORD][1];
const WORD = "library";

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  if (!quiet) console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `  - ${detail}` : ""}`);
};

/** Letters of the target that the card must not be showing. */
const lettersOf = (text) => new Set(text.toLowerCase().match(/[a-z]/g) ?? []);

const maskedOnly = (promptText, target) => {
  // Everything the prompt may show before the learner has typed: masks, spaces, punctuation.
  if (/[A-Za-z0-9]/.test(promptText)) return false;
  const allowed = new Set(["·", " ", "'", "’", ",", ".", "?", "!", "-", ":"]);
  return [...promptText].every((ch) => allowed.has(ch)) && promptText.length >= target.length - 2;
};

/** The element that visually holds the card: a grid tile or a list row. */
const CARD = ".tile, .row";

async function newIsolatedContext(browser, viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => sessionStorage.setItem("word-atlas:disable-local-sync", "1"));
  return context;
}

async function run(browser, { width, height, view, mode, query }, checks) {
  const context = await newIsolatedContext(browser, { width, height });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  const params = new URLSearchParams();
  if (mode) params.set("mode", mode);
  if (query) params.set("q", query);
  if (view) params.set("view", view);
  await page.goto(`${url}/#/atlas?${params.toString()}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForSelector(`${CARD}, .onboard-tour`, { timeout: 90_000 });
  if (await page.locator(".onboard-tour").count()) await page.locator(".onboard-tour .tour-skip").click();
  await page.waitForSelector(CARD, { timeout: 90_000 });
  await page.waitForSelector('.tile[data-sentences-ready="1"], .row[data-sentences-ready="1"]', { timeout: 90_000 });
  await page.locator(".tile-typing-btn, .row-typing-btn").first().click();
  await page.waitForSelector(".tile-typing-header, .row-typing-hint", { timeout: 30_000 });
  await page.waitForTimeout(200);
  await checks(page, pageErrors);
  await context.close();
}

const promptText = (page) =>
  page.evaluate(
    () => document.querySelector(".tile-typing-prompt, .row-typing-prompt")?.textContent ?? null,
  );

const overflow = (page) =>
  page.evaluate((sel) => {
    const card = document.querySelector(sel);
    if (!card) return null;
    const isList = card.classList.contains("row");
    const bottom = card.getBoundingClientRect().bottom;
    let worst = -Infinity;
    let worstName = "";
    const selectors = isList
      ? [".row-typing-hint", ".row-typing-done", ".row-typing-prompt", ".row-typing-done-line", ".row-typing-reveal"]
      : [".tile-typing-hint", ".tile-typing-done", ".tile-typing-prompt",
        ".tile-typing-done-line", ".tile-typing-close", ".tile-typing-reveal",
        ".tile-revealed-info", ".tile-pos-quiz", ".tile-irreg-drill", ".tile-mem-mini", ".card-freq-rail"];
    for (const s of selectors) {
      for (const el of document.querySelectorAll(s)) {
        const r = el.getBoundingClientRect();
        if (r.height <= 0) continue;
        if (r.bottom - bottom > worst) {
          worst = r.bottom - bottom;
          worstName = s;
        }
      }
    }
    return { overflow: Math.round(worst), worstName, cardH: Math.round(card.getBoundingClientRect().height) };
  }, CARD);

const tickInside = (page) =>
  page.evaluate((sel) => {
    const card = document.querySelector(sel);
    const tick = document.querySelector(".tile-typing-done, .row-typing-done");
    if (!card || !tick) return null;
    const c = card.getBoundingClientRect();
    const t = tick.getBoundingClientRect();
    return t.bottom <= c.bottom + 1 && t.top >= c.top - 1 && t.width > 0;
  }, CARD);

/** The same promises for a sentence card and for a one-word card. */
async function typingChecks(page, pageErrors, { target, forbiddenHint, expectGrammar, isList, label }) {
  const hintText = await page.evaluate(
    () => document.querySelector(".tile-typing-hint, .row-typing-hint")?.textContent?.trim() ?? "",
  );
  check(`${label}: opens with audio button only (no translated hint)`, hintText.includes("Nghe") && (!forbiddenHint || !hintText.includes(forbiddenHint.slice(0, 12))), JSON.stringify(hintText));

  const opened = await promptText(page);
  check(`${label}: opens masked`, maskedOnly(opened, target), JSON.stringify(opened?.slice(0, 24)));
  check(`${label}: spaces masked as dots cleanly`, !opened?.includes(" "), JSON.stringify(opened?.slice(0, 24)));
  check(`${label}: opens with no target letter`, ![...lettersOf(target)].some((c) => opened?.toLowerCase().includes(c)));

  const fitOpen = await overflow(page);
  check(`${label}: open state fits the card`, fitOpen !== null && fitOpen.overflow <= 1, JSON.stringify(fitOpen));

  // A deliberately wrong first character immediately clears to start + hides target.
  await page.locator("input.tile-typing-input, input.row-typing-input").first().focus();
  await page.keyboard.type("q");
  await page.waitForTimeout(200);
  const afterWrongVal = await page.locator("input.tile-typing-input, input.row-typing-input").first().inputValue();
  const promptAfterWrong = await promptText(page);
  const errBanner = (await page.locator(".tile-typing-error, .row-typing-error").first().textContent()) ?? "";
  check(`${label}: wrong keystroke clears input back to start`, afterWrongVal === "" && maskedOnly(promptAfterWrong, target), JSON.stringify({ afterWrongVal, errBanner }));
  check(
    `${label}: wrong notice names own letter and keeps target hidden`,
    errBanner.includes("'q'") && !lettersOf(target).has(errBanner.toLowerCase()),
  );

  // Finish it.
  await page.evaluate(() => {
    const input = document.querySelector("input.tile-typing-input, input.row-typing-input");
    input?.blur();
  });
  await page.locator("input.tile-typing-input, input.row-typing-input").first().fill(target);
  await page.waitForTimeout(400);
  const shown = await promptText(page);
  const norm = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  check(`${label}: finishing shows target directly without redundant done-line`, norm(shown) === norm(target), JSON.stringify(shown?.slice(0, 40)));
  const redundantDoneLine = await page.locator(".tile-typing-done-line, .row-typing-done-line, .tile-typing-reveal, .row-typing-reveal").count();
  check(`${label}: hides "Đúng N ký tự" and "Xem từ/Xem câu" after finishing`, redundantDoneLine === 0, `count=${redundantDoneLine}`);
  check(`${label}: finishing announces itself`, (await tickInside(page)) === true);
  check(`${label}: the tick is not clipped`, await page.locator(".tile-typing-done, .row-typing-done").first().isVisible());
  if (expectGrammar) {
    const grammarBtns = await page.locator(".tile-grammar-btn").count();
    check(`${label}: shows 3 daily grammar choices`, grammarBtns === 3, `count=${grammarBtns}`);
    if (!isList) {
      const grammarFit = await page.evaluate(() => {
        const card = document.querySelector(".tile");
        const box = document.querySelector(".tile-grammar-box");
        if (!card || !box) return null;
        return Math.round(box.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom);
      });
      check(`${label}: daily grammar quiz fits inside card`, grammarFit !== null && grammarFit <= 1, `delta=${grammarFit}`);
    }
  }
  const fitDone = await overflow(page);
  check(`${label}: finished state fits the card`, fitDone !== null && fitDone.overflow <= 1, JSON.stringify(fitDone));
  if (!isList) {
    const audioClip = await page.evaluate(() => {
      const btn = document.querySelector(".tile-typing-audio-btn");
      const hint = document.querySelector(".tile-typing-hint");
      if (!btn || !hint) return null;
      const br = btn.getBoundingClientRect();
      const hr = hint.getBoundingClientRect();
      return { btnW: Math.round(br.width), hintW: Math.round(hr.width), scrollW: btn.scrollWidth, clientW: btn.clientWidth };
    });
    check(
      `${label}: audio button label is not clipped`,
      Boolean(audioClip && audioClip.btnW <= audioClip.hintW + 1 && audioClip.scrollW <= audioClip.clientW + 1),
      JSON.stringify(audioClip),
    );
  }

  check(`${label}: no page errors`, pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "));
}

let browser;
let server = null;

/** Is the app already being served? Then --serve has nothing to do. */
async function reachable(u, timeoutMs = 1500) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(u, { signal: ctrl.signal });
    clearTimeout(t);
    return res.ok;
  } catch {
    return false;
  }
}

if (argv.includes("--serve") && !(await reachable(url))) {
  if (!fs.existsSync(path.join(root, "dist/index.html"))) {
    console.error("[ui-check] no built app. Run: npm run build (or vite build)");
    process.exit(2);
  }
  server = spawn(
    process.execPath,
    [path.join(root, "node_modules/vite/bin/vite.js"), "preview", "--port", "5188", "--strictPort"],
    { cwd: root, stdio: "ignore" },
  );
  const deadline = Date.now() + 40_000;
  let up = false;
  while (Date.now() < deadline) {
    if (await reachable(url)) {
      up = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  if (!up) {
    console.error("[ui-check] the preview server did not come up");
    server.kill();
    process.exit(2);
  }
}

try {
  browser = await chromium.launch({ channel });
} catch (err) {
  console.error(`[ui-check] cannot launch ${channel}: ${err.message.split("\n")[0]}`);
  server?.kill();
  process.exit(2);
}

try {
  await run(browser, { width: 390, height: 844, mode: "daily", query: SENTENCE_WORD }, (page, errs) =>
    typingChecks(page, errs, { target: SENTENCE, forbiddenHint: SENTENCE_VI, expectGrammar: true, isList: false, label: "sentence 390px" }));
  await run(browser, { width: 1280, height: 900, mode: "daily", query: SENTENCE_WORD }, (page, errs) =>
    typingChecks(page, errs, { target: SENTENCE, forbiddenHint: SENTENCE_VI, expectGrammar: true, isList: false, label: "sentence 1280px" }));
  await run(browser, { width: 1280, height: 900, view: "list", mode: "daily", query: SENTENCE_WORD }, (page, errs) =>
    typingChecks(page, errs, { target: SENTENCE, forbiddenHint: SENTENCE_VI, expectGrammar: true, isList: true, label: "sentence list" }));
  await run(browser, { width: 1280, height: 900, query: WORD }, (page, errs) =>
    typingChecks(page, errs, { target: WORD, forbiddenHint: "", expectGrammar: false, isList: false, label: "word" }));

  // Verify mode=daily persists across topic/POS filters and removed routes fall back cleanly
  const navCtx = await newIsolatedContext(browser, { width: 1280, height: 900 });
  const navPage = await navCtx.newPage();
  const navErrors = [];
  navPage.on("pageerror", (e) => navErrors.push(e.message));
  await navPage.goto(`${url}/#/atlas?mode=daily`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await navPage.waitForSelector(`${CARD}, .onboard-tour`, { timeout: 90_000 });
  if (await navPage.locator(".onboard-tour").count()) await navPage.locator(".onboard-tour .tour-skip").click();
  await navPage.waitForSelector('[aria-label="Chủ đề"] .chip-btn', { timeout: 30_000 });
  await navPage.locator('[aria-label="Chủ đề"] .chip-btn').nth(1).click();
  await navPage.waitForTimeout(200);
  check("mode=daily persists after topic change", navPage.url().includes("mode=daily"), navPage.url());
  // Verify POS chip "Động từ (V)" uses primary POS (1,353 primary verbs), excluding noun homographs like "wind" & "paint"
  await navPage.locator('[aria-label="Chủ đề"] .chip-btn').first().click();
  await navPage.waitForTimeout(150);
  await navPage.locator('[aria-label="Từ loại"] .chip-btn', { hasText: "Động từ (V)" }).click();
  await navPage.waitForTimeout(200);
  const verbUrl = navPage.url();
  const verbCountText = ((await navPage.locator(".result-count").first().textContent()) || "").trim();
  const verbNum = parseInt(verbCountText.replace(/[^0-9]/g, ""), 10);
  check("POS filter Động từ (V) narrows strictly to 1,353 primary verbs", verbUrl.includes("pos=v") && verbUrl.includes("mode=daily") && verbNum === 1353, `${verbUrl} | ${verbCountText}`);
  // Clicking a card at 1280px opens modal WordSheet directly (no right-hand .wb-pane sidebar)
  // Allow 60s because rapid filter switches queue ~149 eager thumb/*.webp ahead of entries/<n>.json on HTTP/1.1 vite preview (~32.9s measured on HDD).
  await navPage.locator(".tile").first().click();
  await navPage.waitForSelector(".sheet .headword", { timeout: 60_000 });
  const sidebarCount = await navPage.locator(".wb-pane").count();
  await navPage.keyboard.press("Escape");
  await navPage.waitForTimeout(150);
  check("Clicking a card at 1280px opens WordSheet modal directly without sidebar", sidebarCount === 0, `wbPane=${sidebarCount}`);
  await navPage.locator('[aria-label="Từ loại"] .chip-btn').first().click();
  await navPage.locator('[aria-label="Chủ đề"] .chip-btn').first().click();
  await navPage.locator('[aria-label="Ngữ pháp"] .chip-btn').nth(1).click();
  await navPage.waitForTimeout(300);
  const gUrl = navPage.url();
  const gCountText = (await navPage.locator(".result-count").first().textContent()) || "";
  check("Grammar filter selects wh_question in mode=daily with matching daily cards", gUrl.includes("grammar=wh_question") && gUrl.includes("mode=daily") && !gCountText.startsWith("0 "), `${gUrl} | ${gCountText}`);

  // Verify X does NOT hide completed card (stays dimmed), grammar is unpenalized, wrong sentence clears & demotes on 4th miss, and draggable 0..7 bar works
  await navPage.goto(`${url}/#/atlas?q=${encodeURIComponent(WORD)}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".tile .card-freq-rail input[type='range']", { timeout: 30_000 });
  const barRange = navPage.locator(".tile .card-freq-rail input[type='range']").first();
  await barRange.fill("5"); // jump to stage 4 (7 ngay -> value 5)
  await barRange.dispatchEvent("change");
  await navPage.waitForTimeout(150);
  const afterBarLabel = await navPage.locator(".tile .card-freq-label").first().textContent();
  const staysDimmed = await navPage.locator(".tile.is-mem-done").count();
  check("Frequency bar 0..7 updates card schedule and keeps card dimmed inline", afterBarLabel?.includes("7 ngày") && staysDimmed >= 1, `${afterBarLabel} / dimmed=${staysDimmed}`);

  const studyBtnBefore = ((await navPage.locator(".tile-typing-btn").first().textContent()) || "").trim();
  check("Learned card displays Ôn tập button instead of keyboard icon", studyBtnBefore === "Ôn tập", `label=${studyBtnBefore}`);
  await navPage.locator(".tile-typing-btn").first().click();
  await navPage.waitForSelector("input.tile-typing-input", { timeout: 10_000 });
  // Type valid prefix "lib", then wrong single char 'x' -> must wipe input to "" immediately (miss 1..3)
  for (let m = 1; m <= 3; m += 1) {
    await navPage.locator("input.tile-typing-input").first().focus();
    await navPage.keyboard.type("libx");
    await navPage.waitForTimeout(80);
  }
  const err3 = await navPage.locator(".tile-typing-error").first().textContent();
  const clearedAfterWrong = await navPage.locator("input.tile-typing-input").first().inputValue();
  const labelAfter3 = await navPage.locator(".tile .card-freq-label").first().textContent();
  await navPage.keyboard.type("x");
  await navPage.waitForTimeout(80);
  const err4 = await navPage.locator(".tile-typing-error").first().textContent();
  check("Wrong char wipes input to char 0 and demotes only on 4th miss", clearedAfterWrong === "" && !!err3?.includes("3/3") && !!labelAfter3?.includes("Sai 3/3") && !!err4?.includes("Sai quá 3 lần"), `${err3} -> ${err4}`);

  // Pass word and press X: card must remain visible & dimmed (not vanish)
  await navPage.locator("input.tile-typing-input").first().fill(WORD);
  await navPage.waitForTimeout(200);
  await navPage.locator(".tile-typing-close").first().click();
  await navPage.waitForTimeout(200);
  const countAfterClose = await navPage.locator(".tile").count();
  const dimmedAfterClose = await navPage.locator(".tile.is-mem-done").count();
  check("Clicking X keeps completed card visible in dimmed state", countAfterClose >= 1 && dimmedAfterClose >= 1, `tiles=${countAfterClose}, dimmed=${dimmedAfterClose}`);

  // Optional grammar on Câu Hàng ngày: picking wrong option does NOT penalize card misses,
  // while reviewing an already-learned card REQUIRES picking the right grammar before advancing stage
  await navPage.goto(`${url}/#/atlas?view=grid&mode=daily&q=${encodeURIComponent(SENTENCE_WORD)}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 30_000 });
  await navPage.locator(".tile-typing-btn").first().click();
  await navPage.waitForSelector("input.tile-typing-input", { timeout: 10_000 });
  await navPage.locator("input.tile-typing-input").first().fill(SENTENCE);
  await navPage.waitForTimeout(200);
  const skipFirstCount = await navPage.locator(".tile-grammar-box .tile-mem-close", { hasText: "Bỏ qua" }).count();
  const grammarChoices = await navPage.locator(".tile-grammar-btn").count();
  for (let i = 0; i < grammarChoices; i += 1) {
    if (await navPage.locator(".tile-grammar-ok").count()) break;
    const cls = (await navPage.locator(".tile-grammar-btn").nth(i).getAttribute("class")) || "";
    if (!cls.includes("is-wrong")) {
      await navPage.locator(".tile-grammar-btn").nth(i).click();
      await navPage.waitForTimeout(80);
    }
  }
  const grammarBanner = await navPage.locator(".tile-grammar-box").first().textContent();
  const freqLabelDaily = await navPage.locator(".tile .card-freq-label").first().textContent();
  check("Daily grammar choices never record Sai misses on card memory", skipFirstCount === 1 && !grammarBanner?.includes("Sai ") && !freqLabelDaily?.includes("Sai "), `${grammarBanner} | ${freqLabelDaily}`);

  // Close and immediately review the completed daily card again -> Bỏ qua hidden and stage gated until grammar passes
  await navPage.locator(".tile-grammar-box .tile-mem-close").first().click();
  await navPage.waitForTimeout(150);
  await navPage.locator(".tile-typing-btn").first().click();
  await navPage.waitForSelector("input.tile-typing-input", { timeout: 10_000 });
  await navPage.locator("input.tile-typing-input").first().fill(SENTENCE);
  await navPage.waitForSelector(".tile-grammar-btn", { timeout: 10_000 });
  const skipReviewCount = await navPage.locator(".tile-grammar-box .tile-mem-close", { hasText: "Bỏ qua" }).count();
  const reviewGrammarLabel = (await navPage.locator(".tile-grammar-label").first().textContent()) || "";
  const stageBeforeReviewGrammar = (await navPage.locator(".tile .card-freq-label").first().textContent()) || "";
  for (let i = 0; i < 6; i += 1) {
    if (await navPage.locator(".tile-grammar-ok").count()) break;
    const btn = navPage.locator(".tile-grammar-btn:not(.is-wrong)").first();
    if (!(await btn.count())) break;
    await btn.click();
    await navPage.waitForTimeout(80);
  }
  await navPage.waitForSelector(".tile-grammar-ok", { timeout: 5_000 });
  const stageAfterReviewGrammar = (await navPage.locator(".tile .card-freq-label").first().textContent()) || "";
  check(
    "Reviewing daily card requires grammar selection before advancing stage",
    skipReviewCount === 0 &&
    reviewGrammarLabel.includes("Ôn ngữ pháp") &&
    stageBeforeReviewGrammar.includes("6 giờ") &&
    stageAfterReviewGrammar.includes("1 ngày") &&
    !stageAfterReviewGrammar.includes("Sai "),
    `skip=${skipReviewCount}, label=${reviewGrammarLabel}, before=${stageBeforeReviewGrammar}, after=${stageAfterReviewGrammar}`,
  );

  // Reviewing under "Đến hạn ôn" must KEEP the card & grammar explanation visible after picking right grammar until "Đóng"
  await navPage.waitForTimeout(350);
  await navPage.evaluate(() => {
    for (let k = 0; k < localStorage.length; k += 1) {
      const key = localStorage.key(k);
      if (key && key.startsWith("word-atlas:v2:")) {
        const parsed = JSON.parse(localStorage.getItem(key) || "{}");
        if (parsed.atlasMemory) {
          for (const id of Object.keys(parsed.atlasMemory)) {
            parsed.atlasMemory[id].due = Date.now() - 60_000;
          }
          localStorage.setItem(key, JSON.stringify(parsed));
        }
      }
    }
  });
  await navPage.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 30_000 });
  await navPage.waitForSelector('.chip-btn', { timeout: 15_000 });
  await navPage.locator(".chip-btn", { hasText: "Đến hạn ôn" }).click();
  await navPage.waitForSelector(".tile-typing-btn", { timeout: 10_000 });
  await navPage.locator(".tile-typing-btn").first().click();
  await navPage.waitForSelector("input.tile-typing-input", { timeout: 10_000 });
  await navPage.locator("input.tile-typing-input").first().fill(SENTENCE);
  await navPage.waitForSelector(".tile-grammar-btn", { timeout: 10_000 });
  for (let i = 0; i < 6; i += 1) {
    if (await navPage.locator(".tile-grammar-ok").count()) break;
    const btn = navPage.locator(".tile-grammar-btn:not(.is-wrong)").first();
    if (!(await btn.count())) break;
    await btn.click();
    await navPage.waitForTimeout(80);
  }
  await navPage.waitForSelector(".tile-grammar-hint", { timeout: 5_000 });
  const dueStayTiles = await navPage.locator(".tile").count();
  const dueHintText = ((await navPage.locator(".tile-grammar-hint").first().textContent()) || "").trim();
  const dueHintVisible = await navPage.locator(".tile-grammar-hint").first().isVisible();
  await navPage.locator(".tile-grammar-box .tile-mem-close").first().click();
  await navPage.waitForTimeout(150);
  const dueTilesAfterClose = await navPage.locator(".tile").count();
  const dueToggleStillVisible = await navPage.locator(".chip-btn", { hasText: "Đến hạn ôn" }).count();
  check(
    "Due-only review keeps card and grammar hint visible until Đóng",
    dueStayTiles === 1 &&
    dueHintVisible &&
    dueHintText.length > 10 &&
    dueTilesAfterClose === 0 &&
    dueToggleStillVisible === 1,
    `stay=${dueStayTiles}, visible=${dueHintVisible}, hint=${dueHintText.slice(0, 30)}, after=${dueTilesAfterClose}, toggle=${dueToggleStillVisible}`,
  );

  // Verify 2-tab NN2-POLAROID shell, opaque scrolled header, crisp black Uncle Hồ mark, and offline Sentence Drill
  await navPage.goto(`${url}/#/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".today-head", { timeout: 30_000 });
  await navPage.evaluate(() => window.scrollTo(0, 260));
  await navPage.waitForTimeout(150);
  const shellAudit = await navPage.evaluate(() => {
    const navLinks = [...document.querySelectorAll(".topnav a")].map((a) => (a.textContent || "").trim());
    const tabLinks = [...document.querySelectorAll(".tabbar a")].map((a) => (a.textContent || "").trim());
    const topbar = document.querySelector(".topbar");
    const topbarBg = topbar ? getComputedStyle(topbar).backgroundColor : "";
    const topbarZ = topbar ? Number(getComputedStyle(topbar).zIndex || 0) : 0;
    const themeAttr = document.documentElement.getAttribute("data-theme");
    const markSvg = document.querySelector(".topbar svg.mark");
    const markPath = document.querySelector(".topbar svg.mark path");
    const markW = markSvg ? markSvg.getBoundingClientRect().width : 0;
    const markFill = markPath ? getComputedStyle(markPath).fill : "";
    const slopCount = document.querySelectorAll(".eyebrow, .galaxy-panel, .topics-panel, .path-panel, img[src*='hero.webp']").length;
    return { navLinks, tabLinks, topbarBg, topbarZ, themeAttr, markW, markFill, slopCount };
  });
  check(
    "2-tab shell renders with opaque header, black >=44px Uncle Hồ mark, and 0 slop",
    shellAudit.navLinks.length === 2 &&
    shellAudit.navLinks[0] === "Tiến độ" &&
    shellAudit.navLinks[1] === "Học và làm" &&
    shellAudit.tabLinks.length === 2 &&
    shellAudit.topbarBg !== "" &&
    shellAudit.topbarBg !== "rgba(0, 0, 0, 0)" &&
    shellAudit.topbarBg !== "transparent" &&
    shellAudit.topbarZ >= 30 &&
    shellAudit.themeAttr === "light" &&
    shellAudit.markW >= 44 &&
    (shellAudit.markFill === "rgb(17, 17, 17)" || shellAudit.markFill === "rgb(0, 0, 0)") &&
    shellAudit.slopCount === 0,
    JSON.stringify(shellAudit),
  );

  // Verify fixed Uncle Ho motto under heading, no time toggle/stat, and zero vertical jump in rotating quote band
  const todayCleanCheck = await navPage.evaluate(() => {
    const motto = (document.querySelector(".almanac-fixed-motto")?.textContent || "").trim();
    const timeToggle = document.querySelectorAll(".goal-toggle").length;
    const statsText = (document.querySelector(".almanac-stats-band")?.textContent || "");
    const band = document.querySelector(".almanac-quote-band");
    const slides = [...document.querySelectorAll(".almanac-quote-slide")];
    const heights = [];
    if (band && slides.length >= 2) {
      for (const idx of [0, 7, 12]) { // medium, longest, shortest quotes
        slides.forEach((s, i) => s.classList.toggle("is-active", i === idx));
        heights.push(Math.round(band.getBoundingClientRect().height));
      }
      slides.forEach((s, i) => s.classList.toggle("is-active", i === 0));
    }
    const maxDelta = heights.length ? Math.max(...heights) - Math.min(...heights) : 999;
    return {
      hasMotto: motto.includes("10 chữ") && motto.includes("300 chữ") && motto.includes("kha khá"),
      timeToggle,
      hasTimeStat: statsText.includes("Thời gian hôm nay"),
      statCount: document.querySelectorAll(".almanac-stat-item").length,
      heights,
      maxDelta,
    };
  });
  check(
    "Today tab removes time mode/stat, shows fixed Uncle Ho motto, and locks quote band height",
    todayCleanCheck.hasMotto &&
    todayCleanCheck.timeToggle === 0 &&
    !todayCleanCheck.hasTimeStat &&
    todayCleanCheck.statCount === 5 &&
    todayCleanCheck.maxDelta <= 1,
    JSON.stringify(todayCleanCheck),
  );

  // Verify brand-new user sees focus spotlight overview tour with NO level selection screen
  const freshCtx = await newIsolatedContext(browser, { width: 1280, height: 900 });
  const freshPage = await freshCtx.newPage();
  await freshPage.goto(`${url}/#/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await freshPage.waitForSelector(".onboard-tour[role='dialog']", { timeout: 30_000 });
  const onboardCheck = await freshPage.evaluate(() => ({
    step: document.querySelector(".onboard-tour .tour-step-count")?.textContent?.trim() || "",
    hasSpot: Boolean(document.querySelector(".onboard-tour .tour-spotlight")),
    hasLevelField: (document.body.textContent || "").includes("Trình độ xuất phát"),
  }));
  await freshPage.locator(".onboard-tour .tour-skip").click();
  await freshPage.waitForTimeout(150);
  const onboardClosed = (await freshPage.locator(".onboard-tour").count()) === 0;
  await freshCtx.close();
  check(
    "New user gets focus overview tour with zero level-selection step",
    onboardCheck.step === "Bước 1/7" && onboardCheck.hasSpot && !onboardCheck.hasLevelField && onboardClosed,
    JSON.stringify({ ...onboardCheck, onboardClosed }),
  );

  // Seed deterministic learned FSRS word (`visit`) after goal-toggle flush completes, then reload before #/practice
  await navPage.evaluate(() => {
    for (const lsName of Object.keys(localStorage)) {
      if (lsName.startsWith("word-atlas:v2:")) {
        const parsed = JSON.parse(localStorage.getItem(lsName) || "{}");
        parsed.cards = {
          visit: { due: Date.now() - 10_000, s: 2, d: 5, el: 0, sd: 1, ls: 0, reps: 1, lapses: 0, st: 2, seen: Date.now() - 86_400_000 },
        };
        parsed.atlasMemory = {};
        localStorage.setItem(lsName, JSON.stringify(parsed));
      }
    }
  });
  // Seed deterministic learned FSRS word (`visit`) after goal-toggle flush completes
  await navPage.evaluate(() => {
    for (const lsName of Object.keys(localStorage)) {
      if (lsName.startsWith("word-atlas:v2:")) {
        const parsed = JSON.parse(localStorage.getItem(lsName) || "{}");
        parsed.cards = {
          visit: { due: Date.now() - 10_000, s: 2, d: 5, el: 0, sd: 1, ls: 0, reps: 1, lapses: 0, st: 2, seen: Date.now() - 86_400_000 },
        };
        parsed.atlasMemory = {};
        localStorage.setItem(lsName, JSON.stringify(parsed));
      }
    }
  });
  await navPage.goto(`${url}/#/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".goal-today-summary[data-word-atlas-today]", { timeout: 15_000 });

  // Verify legacy #/practice route renders Atlas filtered to the requested grammar pattern
  await navPage.goto(`${url}/#/practice?frame=conditional`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  const practiceRedirectCheck = await navPage.evaluate(() => ({
    hasAtlasPage: document.querySelectorAll(".page.atlas").length === 1,
    activeMode: document.querySelector('.study-mode-tab[aria-selected="true"]')?.textContent?.trim() || "",
    activeGrammar: document.querySelector('[aria-label="Ngữ pháp"] .chip-btn.is-on')?.textContent?.trim() || "",
  }));
  check(
    "Legacy #/practice?frame=... renders Atlas daily grammar filter cleanly",
    practiceRedirectCheck.hasAtlasPage &&
    practiceRedirectCheck.activeMode.includes("Câu Hàng ngày") &&
    practiceRedirectCheck.activeGrammar.includes("Câu điều kiện"),
    JSON.stringify(practiceRedirectCheck),
  );

  // Atlas 17 Grammar Patterns & Irregular Verbs (V1-V2-V3) keeping 2 primary tabs clean
  await navPage.goto(`${url}/#/atlas`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".study-mode-tab", { timeout: 15_000 });
  await navPage.locator(".study-mode-tab", { hasText: "17 Mẫu Ngữ pháp" }).click();
  await navPage.waitForSelector(".grammar-card", { timeout: 10_000 });
  const grammarCardCount = await navPage.locator(".grammar-card").count();
  const grammarUrl = navPage.url();
  const practiceFrameBtnCount = await navPage.locator(".grammar-card button", { hasText: "Luyện khung" }).count();
  await navPage.locator(".grammar-card .btn-primary").first().click();
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 30_000 });
  const jumpedGrammarUrl = navPage.url();
  check(
    "Atlas 17 Grammar view omits Luyện khung and opens matching daily sentences in Atlas",
    grammarUrl.includes("view=grammar") &&
    grammarCardCount === 17 &&
    practiceFrameBtnCount === 0 &&
    jumpedGrammarUrl.includes("mode=daily") &&
    jumpedGrammarUrl.includes("grammar=wh_question"),
    `url=${grammarUrl}, cards=${grammarCardCount}, practiceBtns=${practiceFrameBtnCount}, jumped=${jumpedGrammarUrl}`,
  );

  await navPage.goto(`${url}/#/atlas?view=irregular`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".irreg-row", { timeout: 15_000 });
  const totalIrregRows = await navPage.locator(".irreg-row").count();
  await navPage.locator('input[aria-label="Tìm động từ bất quy tắc"]').fill("swam");
  await navPage.waitForTimeout(100);
  const filteredSwamCount = await navPage.locator(".irreg-row").count();
  await navPage.locator("button", { hasText: "Tự kiểm tra V2–V3" }).click();
  await navPage.waitForSelector(".irreg-masked", { timeout: 5_000 });
  const maskedCount = await navPage.locator(".irreg-masked").count();
  await navPage.locator(".irreg-reveal-btn").first().click();
  const maskedAfterReveal = await navPage.locator(".irreg-masked").count();
  await navPage.locator(".irreg-word-link").first().click();
  await navPage.waitForSelector(".sheet", { timeout: 10_000 });
  const sheetWordText = (await navPage.locator(".sheet .headword").first().textContent()) || "";
  await navPage.keyboard.press("Escape");
  check(
    "Atlas Irregular Verbs view supports search, Active Recall masking, and Atlas WordSheet link",
    totalIrregRows >= 140 &&
    filteredSwamCount === 1 &&
    maskedCount === 2 &&
    maskedAfterReveal === 0 &&
    sheetWordText.toLowerCase() === "swim",
    `rows=${totalIrregRows}, swamHits=${filteredSwamCount}, masked=${maskedCount}->${maskedAfterReveal}, sheet=${sheetWordText}`,
  );

  // Verify word-mode card button shows "Học" before learning, always plays the word's own pronunciation (uk/us)
  // in both grid and list views (while daily mode keeps ex sentence audio), and noun homograph "wind" does NOT prompt V1-V2-V3
  await navPage.goto(`${url}/#/atlas?q=wind`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  await navPage.evaluate(() => {
    const w = window;
    w.__playedAudioSrcs = [];
    if (!w.__origAudioCtor) {
      const Orig = w.Audio;
      w.__origAudioCtor = Orig;
      w.Audio = function PatchedAudio(src) {
        if (typeof src === "string") w.__playedAudioSrcs.push(src);
        return new Orig(src);
      };
    }
  });
  const windFreshLabel = ((await navPage.locator(".tile-typing-btn").first().textContent()) || "").trim();
  const windPeekAudioKind = await navPage.locator(".tile-peek-audio-btn").first().getAttribute("data-audio-kind");
  const windPeekAudioUrl = await navPage.locator(".tile-peek-audio-btn").first().getAttribute("data-audio-url");
  await navPage.locator(".tile-peek-audio-btn").first().click();
  await navPage.waitForTimeout(100);
  await navPage.locator(".tile-typing-btn").first().click();
  await navPage.waitForSelector("input.tile-typing-input", { timeout: 15_000 });
  const windTypingAudioKind = await navPage.locator(".tile-typing-audio-btn").first().getAttribute("data-audio-kind");
  const windTypingAudioUrl = await navPage.locator(".tile-typing-audio-btn").first().getAttribute("data-audio-url");
  const windIrregSteps = await navPage.locator(".tile-irreg-steps").count();
  await navPage.locator("input.tile-typing-input").first().fill("wind");
  await navPage.waitForTimeout(250);
  const windDoneCount = await navPage.locator(".tile-typing-done").count();
  const windDoneAudioKind = await navPage.locator(".tile-typing-audio-btn").first().getAttribute("data-audio-kind");
  const windDoneAudioUrl = await navPage.locator(".tile-typing-audio-btn").first().getAttribute("data-audio-url");
  const windPlayedSrcs = await navPage.evaluate(() => window.__playedAudioSrcs || []);
  const windIrregSummary = await navPage.locator(".tile-irreg-summary").count();
  const windPosLabels = await navPage.locator(".tile-pos-choice").allTextContents();
  await navPage.locator(".tile-pos-choice", { hasText: "Danh từ" }).click();
  await navPage.waitForTimeout(120);
  const windPosOk = ((await navPage.locator(".tile-pos-ok").first().textContent()) || "").trim();
  await navPage.locator(".tile-typing-close").first().click();
  await navPage.waitForTimeout(150);
  const windAfterLabel = ((await navPage.locator(".tile-typing-btn").first().textContent()) || "").trim();
  // Also verify list view word audio and daily mode sentence audio
  await navPage.goto(`${url}/#/atlas?view=list&q=wind`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".row-peek-audio-btn", { timeout: 30_000 });
  const listWordPeekKind = await navPage.locator(".row-peek-audio-btn").first().getAttribute("data-audio-kind");
  const listWordPeekUrl = await navPage.locator(".row-peek-audio-btn").first().getAttribute("data-audio-url");
  await navPage.locator(".row-typing-btn").first().click();
  await navPage.waitForSelector(".row-typing-audio-btn", { timeout: 15_000 });
  const listWordTypingKind = await navPage.locator(".row-typing-audio-btn").first().getAttribute("data-audio-kind");
  const listWordTypingUrl = await navPage.locator(".row-typing-audio-btn").first().getAttribute("data-audio-url");
  await navPage.goto(`${url}/#/atlas?view=grid&mode=daily&q=${encodeURIComponent(SENTENCE_WORD)}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  const dailyPeekKind = await navPage.locator(".tile-peek-audio-btn").first().getAttribute("data-audio-kind");
  const dailyPeekUrl = await navPage.locator(".tile-peek-audio-btn").first().getAttribute("data-audio-url");
  check(
    "Word card uses Học/Ôn tập labels, plays word audio (uk/us) everywhere in grid & list while daily keeps sentence audio (ex), and wind (n. Gió) never forces V1-V2-V3",
    windFreshLabel === "Học" &&
    windAfterLabel === "Ôn tập" &&
    windPeekAudioKind === "word" &&
    Boolean(windPeekAudioUrl && /\/audio\/(?:uk|us)\/wind\.mp3/.test(windPeekAudioUrl)) &&
    windTypingAudioKind === "word" &&
    Boolean(windTypingAudioUrl && /\/audio\/(?:uk|us)\/wind\.mp3/.test(windTypingAudioUrl)) &&
    windDoneAudioKind === "word" &&
    Boolean(windDoneAudioUrl && /\/audio\/(?:uk|us)\/wind\.mp3/.test(windDoneAudioUrl)) &&
    windPlayedSrcs.length >= 3 &&
    windPlayedSrcs.every((src) => /\/audio\/(?:uk|us)\/wind\.mp3/.test(src)) &&
    listWordPeekKind === "word" &&
    Boolean(listWordPeekUrl && /\/audio\/(?:uk|us)\/wind\.mp3/.test(listWordPeekUrl)) &&
    listWordTypingKind === "word" &&
    Boolean(listWordTypingUrl && /\/audio\/(?:uk|us)\/wind\.mp3/.test(listWordTypingUrl)) &&
    dailyPeekKind === "ex" &&
    Boolean(dailyPeekUrl?.includes(`/audio/ex/${SENTENCE_WORD}.mp3`)) &&
    windIrregSteps === 0 &&
    windDoneCount === 1 &&
    windIrregSummary === 0 &&
    windPosLabels.includes("Danh từ") &&
    windPosOk.includes("Danh từ"),
    JSON.stringify({ windFreshLabel, windAfterLabel, windPeekAudioKind, windPeekAudioUrl, windTypingAudioKind, windTypingAudioUrl, windDoneAudioKind, windDoneAudioUrl, windPlayedSrcs, listWordPeekKind, listWordPeekUrl, listWordTypingKind, listWordTypingUrl, dailyPeekKind, dailyPeekUrl, windIrregSteps, windDoneCount, windIrregSummary, windPosLabels, windPosOk }),
  );

  // Verify outer POS badges are hidden, irregular verbs require sequential V1 -> V2 -> V3 before passing,
  // auto-pronounce V2/V3 on step advance and expose clickable V1/V2/V3 audio chips on finish,
  // IPA is clearly legible, and optional POS quiz omits the redundant "Bỏ qua" button.
  await navPage.goto(`${url}/#/atlas?q=swim`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  await navPage.evaluate(() => {
    const w = window;
    w.__spokenTexts = [];
    if (w.speechSynthesis && !w.__origSpeak) {
      w.__origSpeak = w.speechSynthesis.speak.bind(w.speechSynthesis);
      w.speechSynthesis.speak = (u) => {
        if (u && typeof u.text === "string") w.__spokenTexts.push(u.text);
        if (u && typeof u.onend === "function") setTimeout(() => u.onend(new Event("end")), 10);
      };
    }
  });
  const outerPosCount = await navPage.locator(".tile-pos-badges, .row-pos-badges").count();
  await navPage.locator(".tile-typing-btn").first().click();
  await navPage.waitForSelector("input.tile-typing-input", { timeout: 15_000 });
  await navPage.locator("input.tile-typing-input").first().fill("swim");
  await navPage.waitForTimeout(200);
  const afterV1Done = await navPage.locator(".tile-typing-done").count();
  const activeAfterV1 = ((await navPage.locator(".tile-irreg-step.is-active").first().textContent()) || "").trim();
  const v2AudioKind = await navPage.locator(".tile-typing-audio-btn").first().getAttribute("data-audio-kind");
  await navPage.locator("input.tile-typing-input").first().fill("swam");
  await navPage.waitForTimeout(200);
  const afterV2Done = await navPage.locator(".tile-typing-done").count();
  const activeAfterV2 = ((await navPage.locator(".tile-irreg-step.is-active").first().textContent()) || "").trim();
  const v3AudioKind = await navPage.locator(".tile-typing-audio-btn").first().getAttribute("data-audio-kind");
  await navPage.locator("input.tile-typing-input").first().fill("swum");
  await navPage.waitForTimeout(350);
  const spokenOnAdvance = await navPage.evaluate(() => [...(window.__spokenTexts || [])]);
  const irregChipCount = await navPage.locator(".tile-irreg-audio-chip").count();
  await navPage.evaluate(() => { window.__spokenTexts = []; });
  if (irregChipCount === 3) {
    await navPage.locator('.tile-irreg-audio-chip[data-audio-kind="irreg-v2"]').first().click();
    await navPage.waitForTimeout(80);
    await navPage.locator('.tile-irreg-audio-chip[data-audio-kind="irreg-v3"]').first().click();
    await navPage.waitForTimeout(80);
  }
  const spokenOnChips = await navPage.evaluate(() => [...(window.__spokenTexts || [])]);
  const doneMeaningText = ((await navPage.locator(".tile-done-zh").first().textContent()) || "").trim();
  const doneIpaInfo = await navPage.evaluate(() => {
    const el = document.querySelector(".tile-done-ipa");
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { text: (el.textContent || "").trim(), fontSize: parseFloat(cs.fontSize) };
  });
  const posChoicesCount = await navPage.locator(".tile-pos-choice").count();
  const grammarPromptText = ((await navPage.locator(".tile-grammar-prompt").first().textContent()) || "").trim();
  const grammarChoicesCount = await navPage.locator(".tile-grammar-btn").count();
  const posSkipCount = await navPage.locator(".tile-pos-skip").count();
  const dupIrregInputs = await navPage.locator(".tile-irreg-input").count();
  const irregSummaryText = ((await navPage.locator(".tile-irreg-summary").first().textContent()) || "").trim();
  let posOkText = "";
  for (let i = 0; i < posChoicesCount; i += 1) {
    if (await navPage.locator(".tile-pos-ok").count()) break;
    await navPage.locator(".tile-pos-choice:not(.is-wrong)").first().click();
    await navPage.waitForTimeout(100);
  }
  posOkText = ((await navPage.locator(".tile-pos-ok").first().textContent()) || "").trim();
  let grammarOkText = "";
  for (let i = 0; i < grammarChoicesCount; i += 1) {
    if (await navPage.locator(".tile-grammar-ok").count()) break;
    await navPage.locator(".tile-grammar-btn:not(.is-wrong)").first().click();
    await navPage.waitForTimeout(100);
  }
  grammarOkText = ((await navPage.locator(".tile-grammar-ok").first().textContent()) || "").trim();
  check(
    "Atlas irregular verbs require sequential V1->V2->V3, pronounce V2/V3 on advance and chips, show 3-option POS & 3-option random grammar quiz",
    outerPosCount === 0 &&
    afterV1Done === 0 &&
    activeAfterV1.startsWith("V2") &&
    v2AudioKind === "irreg-v2" &&
    afterV2Done === 0 &&
    activeAfterV2.startsWith("V3") &&
    v3AudioKind === "irreg-v3" &&
    spokenOnAdvance.some((t) => t.includes("swam")) &&
    spokenOnAdvance.some((t) => t.includes("swum")) &&
    irregChipCount === 3 &&
    spokenOnChips.includes("swam") &&
    spokenOnChips.includes("swum") &&
    doneMeaningText.length > 0 &&
    !/^(v|n|adj|adv)\.\s/i.test(doneMeaningText) &&
    Boolean(doneIpaInfo && doneIpaInfo.text.length > 0 && doneIpaInfo.fontSize >= 13) &&
    posChoicesCount === 3 &&
    grammarPromptText.length > 8 &&
    grammarChoicesCount === 3 &&
    posSkipCount === 0 &&
    dupIrregInputs === 0 &&
    irregSummaryText.includes("swim") &&
    irregSummaryText.includes("swam") &&
    irregSummaryText.includes("swum") &&
    posOkText.includes("Từ loại") &&
    grammarOkText.includes("Ngữ pháp") &&
    navErrors.length === 0,
    JSON.stringify({ outerPosCount, afterV1Done, activeAfterV1, v2AudioKind, afterV2Done, activeAfterV2, v3AudioKind, spokenOnAdvance, irregChipCount, spokenOnChips, doneIpaInfo, posChoicesCount, grammarPromptText, grammarChoicesCount, posSkipCount, dupIrregInputs, irregSummaryText, posOkText, grammarOkText, errs: navErrors }),
  );

  // Verify multi-row virtual grid typing card never stretches to full .vgrid height
  await navPage.goto(`${url}/#/atlas?q=gr`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  await navPage.locator(".tile").nth(1).locator(".tile-typing-btn").click();
  await navPage.waitForSelector(".tile.is-typing-card", { timeout: 15_000 });
  await navPage.waitForTimeout(250);
  const gridOpen = await navPage.evaluate(() => {
    const vgrid = document.querySelector(".vgrid");
    const typing = document.querySelector(".tile.is-typing-card");
    const sibling = document.querySelector(".tile:not(.is-typing-card)");
    if (!vgrid || !typing || !sibling) return null;
    const t = typing.getBoundingClientRect();
    const s = sibling.getBoundingClientRect();
    const v = vgrid.getBoundingClientRect();
    const rail = typing.querySelector(".card-freq-rail")?.getBoundingClientRect();
    const cs = getComputedStyle(typing);
    return {
      typingH: Math.round(t.height),
      siblingH: Math.round(s.height),
      vgridH: Math.round(v.height),
      pos: cs.position,
      minH: cs.minHeight,
      railDelta: rail ? Math.round(rail.bottom - t.bottom) : null,
    };
  });
  check(
    "Multi-row Atlas typing card stays content-sized instead of stretching to .vgrid height",
    Boolean(
      gridOpen &&
      gridOpen.vgridH > gridOpen.siblingH * 2 &&
      gridOpen.pos === "absolute" &&
      gridOpen.minH !== "100%" &&
      gridOpen.typingH <= Math.max(gridOpen.siblingH * 1.9, 560) &&
      gridOpen.typingH < gridOpen.vgridH * 0.5 &&
      gridOpen.railDelta !== null &&
      gridOpen.railDelta <= 1,
    ),
    JSON.stringify(gridOpen),
  );

  // Verify unfiltered full Atlas (~7,000+ words) keeps scroll anchored and card bounded
  await navPage.goto(`${url}/#/atlas`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  await navPage.evaluate(() => window.scrollTo(0, 0));
  await navPage.waitForTimeout(150);
  await navPage.locator(".tile").nth(1).locator(".tile-typing-btn").click();
  await navPage.waitForSelector(".tile.is-typing-card", { timeout: 15_000 });
  await navPage.waitForTimeout(250);
  const fullOpen = await navPage.evaluate(() => {
    const vgrid = document.querySelector(".vgrid");
    const typing = document.querySelector(".tile.is-typing-card");
    const sibling = document.querySelector(".tile:not(.is-typing-card)");
    if (!vgrid || !typing || !sibling) return null;
    const t = typing.getBoundingClientRect();
    const s = sibling.getBoundingClientRect();
    const v = vgrid.getBoundingClientRect();
    const cs = getComputedStyle(typing);
    return {
      typingH: Math.round(t.height),
      siblingH: Math.round(s.height),
      vgridH: Math.round(v.height),
      scrollY: Math.round(window.scrollY),
      pos: cs.position,
      minH: cs.minHeight,
    };
  });
  await navPage.mouse.move(640, 400);
  await navPage.mouse.wheel(0, 900);
  await navPage.waitForTimeout(250);
  const wheelDown = await navPage.evaluate(() => Math.round(window.scrollY));
  await navPage.mouse.wheel(0, -1500);
  await navPage.waitForTimeout(250);
  const wheelUp = await navPage.evaluate(() => Math.round(window.scrollY));
  check(
    "Unfiltered full Atlas typing card stays bounded and does not jump scrollY",
    Boolean(
      fullOpen &&
      fullOpen.vgridH > 100_000 &&
      fullOpen.pos === "absolute" &&
      fullOpen.minH !== "100%" &&
      fullOpen.typingH <= Math.max(fullOpen.siblingH * 1.9, 560) &&
      fullOpen.scrollY < 800 &&
      wheelDown >= 400 &&
      wheelUp <= 50,
    ),
    JSON.stringify({ ...fullOpen, wheelDown, wheelUp }),
  );

  // Verify POS tooltips, removed Phương pháp nav, and guided spotlight tour
  await navPage.goto(`${url}/#/atlas?q=gr`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  const posTooltips = await navPage.evaluate(() => {
    const btns = [...document.querySelectorAll('[aria-label="Từ loại"] .chip-btn')];
    return {
      total: btns.length,
      withTitle: btns.filter((b) => (b.getAttribute("title") || "").trim().length >= 8).length,
      aboutLinks: document.querySelectorAll('a[href="#/about"]').length,
    };
  });
  check(
    "POS filter chips carry descriptive tooltips and Phương pháp links are removed",
    posTooltips.total === 9 && posTooltips.withTitle === 9 && posTooltips.aboutLinks === 0,
    JSON.stringify(posTooltips),
  );

  // Verify Cách học controls replace old status buttons, audio icon toggle works, and floating ? FAB opens tour
  await navPage.locator('.atlas-study-way button', { hasText: "Nhìn hình để nhớ" }).click();
  await navPage.waitForTimeout(80);
  const visualState = await navPage.evaluate(() => {
    const btns = [...document.querySelectorAll(".atlas-study-way button")].map((b) => b.textContent?.trim());
    const oldStatus = [...document.querySelectorAll('[data-tour="atlas-toolbar"] button')]
      .map((b) => b.textContent?.trim())
      .filter((t) => ["Chưa học", "Đang học", "Đã thuộc", "Đã lưu"].includes(t || ""));
    const toolIcons = [...document.querySelectorAll('[aria-label="Công cụ học tập"] button')];
    return {
      btns,
      oldStatus,
      toolCount: toolIcons.length,
      artMuted: toolIcons[2]?.classList.contains("is-on"),
      audioMuted: toolIcons[3]?.classList.contains("is-on"),
    };
  });
  await navPage.locator('.atlas-study-way button', { hasText: "Nghe để nhớ" }).click();
  await navPage.waitForTimeout(80);
  const audioState = await navPage.evaluate(() => {
    const toolIcons = [...document.querySelectorAll('[aria-label="Công cụ học tập"] button')];
    return {
      artMuted: toolIcons[2]?.classList.contains("is-on"),
      audioMuted: toolIcons[3]?.classList.contains("is-on"),
      veils: document.querySelectorAll(".illo-veil").length,
    };
  });
  await navPage.locator('.atlas-study-way button', { hasText: "Nhìn nghĩa để nhớ" }).click();
  await navPage.waitForTimeout(80);
  const meaningState = await navPage.evaluate(() => {
    const toolIcons = [...document.querySelectorAll('[aria-label="Công cụ học tập"] button')];
    return {
      artMuted: toolIcons[2]?.classList.contains("is-on"),
      audioMuted: toolIcons[3]?.classList.contains("is-on"),
      meaningCues: document.querySelectorAll(".tile-zh.is-meaning-cue").length,
      maskedWords: document.querySelectorAll(".tile-word.is-masked").length,
    };
  });
  await navPage.locator('.atlas-study-way button', { hasText: "Mặc định" }).click();
  await navPage.waitForTimeout(80);
  check(
    "Cách học filters replace old status tabs and sync with eye/image/audio toggles",
    visualState.btns.join("|") === "Mặc định|Nhìn hình để nhớ|Nghe để nhớ|Nhìn nghĩa để nhớ" &&
    visualState.oldStatus.length === 0 &&
    visualState.toolCount === 4 &&
    visualState.artMuted === false &&
    visualState.audioMuted === true &&
    audioState.artMuted === true &&
    audioState.audioMuted === false &&
    audioState.veils > 0 &&
    meaningState.artMuted === true &&
    meaningState.audioMuted === true &&
    meaningState.meaningCues > 0 &&
    meaningState.maskedWords > 0,
    JSON.stringify({ visualState, audioState, meaningState }),
  );

  const fabMeta = await navPage.evaluate(() => {
    const fab = document.querySelector(".atlas-tour-fab");
    if (!fab) return null;
    const cs = getComputedStyle(fab);
    const r = fab.getBoundingClientRect();
    return {
      headerHasOldBtn: document.querySelectorAll(".atlas-head .atlas-tour-btn").length,
      parentTag: fab.parentElement?.tagName,
      pos: cs.position,
      radius: cs.borderRadius,
      text: fab.textContent?.trim(),
      nearBottomRight: r.right >= window.innerWidth - 40 && r.bottom >= window.innerHeight - 40 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
    };
  });
  await navPage.locator(".atlas-tour-fab").click();
  await navPage.waitForSelector('.tour-layer[role="dialog"]', { timeout: 10_000 });
  const tour1 = await navPage.evaluate(() => {
    const c = document.querySelector(".tour-card");
    const s = document.querySelector(".tour-spotlight");
    const r = c?.getBoundingClientRect();
    return {
      step: document.querySelector(".tour-step-count")?.textContent?.trim(),
      hasSpot: Boolean(s),
      inBounds: Boolean(r && r.left >= 0 && r.right <= window.innerWidth + 1 && r.top >= 0 && r.bottom <= window.innerHeight + 1),
    };
  });
  await navPage.locator(".tour-nav .btn-primary").click();
  await navPage.waitForTimeout(150);
  const tour2Step = await navPage.locator(".tour-step-count").textContent();
  await navPage.keyboard.press("Escape");
  await navPage.waitForTimeout(150);
  const tourClosed = (await navPage.locator(".tour-layer").count()) === 0;
  check(
    "Circular bottom-right ? FAB opens Atlas guided spotlight tour, advances steps, fits viewport, and closes on Esc",
    Boolean(
      fabMeta &&
      fabMeta.headerHasOldBtn === 0 &&
      fabMeta.parentTag === "BODY" &&
      fabMeta.pos === "fixed" &&
      fabMeta.radius === "50%" &&
      fabMeta.text === "?" &&
      fabMeta.nearBottomRight &&
      tour1.step?.startsWith("Bước 1/") &&
      tour1.hasSpot &&
      tour1.inBounds &&
      tour2Step?.startsWith("Bước 2/") &&
      tourClosed,
    ),
    JSON.stringify({ fabMeta, tour1, tour2Step, tourClosed }),
  );

  // Verify "Ôn tập nhanh" conveyor (3s/5s/7s): timeout requeues without penalty, first keystroke pauses timer,
  // exact typing advances AND always plays word audio even in visual hideAudio mode, Esc closes.
  await navPage.locator('.quick-speed-inline button', { hasText: "3s" }).click();
  await navPage.locator(".btn-quick-review").click();
  await navPage.waitForSelector(".quick-review-root", { timeout: 10_000 });
  const qrWord1 = (await navPage.locator(".quick-review-root").getAttribute("data-current-word")) || "";
  await navPage.waitForTimeout(3400);
  const qrWordAfterTimeout = (await navPage.locator(".quick-review-root").getAttribute("data-current-word")) || "";
  const qrCountsText = ((await navPage.locator(".quick-review-counts").textContent()) || "").trim();
  const firstChar = qrWordAfterTimeout.slice(0, 1);
  if (firstChar) {
    await navPage.locator(".quick-input").fill(firstChar);
    await navPage.waitForTimeout(150);
  }
  const qrTimerWhileTyping = ((await navPage.locator(".quick-timer-label").textContent()) || "").trim();
  await navPage.locator(".quick-input").fill(qrWordAfterTimeout);
  await navPage.waitForTimeout(850);
  const qrCountsAfterPass = ((await navPage.locator(".quick-review-counts").textContent()) || "").trim();
  await navPage.keyboard.press("Escape");
  await navPage.waitForTimeout(150);
  const qrClosed = (await navPage.locator(".quick-review-root").count()) === 0;
  check(
    "Ôn tập nhanh conveyor requeues on 3s timeout, pauses while typing, advances on pass, and closes on Esc",
    Boolean(
      qrWord1 &&
      qrWordAfterTimeout &&
      qrWord1 !== qrWordAfterTimeout &&
      qrCountsText.includes("Đẩy lại 1") &&
      qrTimerWhileTyping.includes("Đang gõ") &&
      qrCountsAfterPass.includes("Xong 1/") &&
      qrClosed,
    ),
    JSON.stringify({ qrWord1, qrWordAfterTimeout, qrCountsText, qrTimerWhileTyping, qrCountsAfterPass, qrClosed }),
  );

  // Verify Ôn tập nhanh enforces V1 -> V2 -> V3 on irregular verbs (become -> became -> become)
  // and plays word audio on completion even when hideAudio ("Nhìn hình") is active.
  await navPage.goto(`${url}/#/atlas?q=become`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  await navPage.evaluate(() => {
    const w = window;
    w.__playedUrls = [];
    w.__spokenTexts = [];
    const origPlay = HTMLMediaElement.prototype.play;
    if (!w.__origMediaPlayWrapped) {
      w.__origMediaPlayWrapped = true;
      HTMLMediaElement.prototype.play = function () {
        w.__playedUrls.push(this.src || "");
        setTimeout(() => {
          if (typeof this.onended === "function") this.onended(new Event("ended"));
        }, 40);
        return Promise.resolve();
      };
    }
    if (w.speechSynthesis && !w.__origSpeakWrapped) {
      w.__origSpeakWrapped = true;
      w.speechSynthesis.speak = (u) => {
        if (u && typeof u.text === "string") w.__spokenTexts.push(u.text);
        if (u && typeof u.onend === "function") setTimeout(() => u.onend(new Event("end")), 40);
      };
    }
    void origPlay;
  });
  await navPage.locator(".atlas-study-way button", { hasText: "Nhìn hình" }).first().click();
  await navPage.locator(".btn-quick-review").click();
  await navPage.waitForSelector(".quick-review-root", { timeout: 10_000 });
  const qrIrregStage1 = await navPage.locator(".quick-review-root").getAttribute("data-irreg-stage");
  await navPage.locator(".quick-input").fill("become");
  await navPage.waitForTimeout(200);
  const qrIrregStage2 = await navPage.locator(".quick-review-root").getAttribute("data-irreg-stage");
  const qrIrregCountsAfterV1 = ((await navPage.locator(".quick-review-counts").textContent()) || "").trim();
  await navPage.locator(".quick-input").fill("became");
  await navPage.waitForTimeout(200);
  const qrIrregStage3 = await navPage.locator(".quick-review-root").getAttribute("data-irreg-stage");
  await navPage.evaluate(() => { window.__playedUrls = []; window.__spokenTexts = []; });
  await navPage.locator(".quick-input").fill("become");
  await navPage.waitForTimeout(950);
  const qrIrregAudio = await navPage.evaluate(() => ({
    played: [...(window.__playedUrls || [])],
    spoken: [...(window.__spokenTexts || [])],
  }));
  const qrIrregDoneHeading = ((await navPage.locator(".quick-review-done h2").textContent()) || "").trim();
  await navPage.keyboard.press("Escape");
  await navPage.waitForTimeout(150);
  check(
    "Ôn tập nhanh enforces V1 -> V2 -> V3 on irregular verb 'become' and pronounces V1-V2-V3 on pass even with hideAudio",
    Boolean(
      qrIrregStage1 === "1" &&
      qrIrregStage2 === "2" &&
      qrIrregCountsAfterV1.includes("Xong 0/") &&
      qrIrregStage3 === "3" &&
      qrIrregAudio.played.some((u) => u.includes("/become.mp3")) &&
      qrIrregAudio.spoken.includes("became") &&
      qrIrregAudio.spoken.includes("become") &&
      qrIrregDoneHeading.includes("Hoàn thành"),
    ),
    JSON.stringify({ qrIrregStage1, qrIrregStage2, qrIrregCountsAfterV1, qrIrregStage3, qrIrregAudio, qrIrregDoneHeading }),
  );

  // Verify crossing 10 new words today plays bac-ho-10-chu.mp3 automatically WITHOUT rendering any popup banner.
  await navPage.goto(`${url}/#/atlas?q=apple`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  await navPage.evaluate(() => {
    const now = Date.now();
    const d = new Date(now);
    const dk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const saved = localStorage.getItem("word-atlas:v2:word-atlas-open");
    window.__savedProgressBeforeMs = saved;
    const progress = saved ? JSON.parse(saved) : { deckId: "word-atlas-open", cards: {}, days: {}, atlasMemory: {}, bookmarks: [], typing: [], session: null, streak: 0, longestStreak: 0, total: 0 };
    progress.days = progress.days || {};
    progress.days[dk] = { n: 9, r: 0, c: 0, t: 0 };
    if (progress.atlasMemory) delete progress.atlasMemory.apple;
    localStorage.setItem("word-atlas:v2:word-atlas-open", JSON.stringify(progress));
  });
  await navPage.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  await navPage.evaluate(() => {
    const w = window;
    w.__playedUrls = [];
    if (!w.__origMediaPlayWrapped) {
      w.__origMediaPlayWrapped = true;
      HTMLMediaElement.prototype.play = function () {
        w.__playedUrls.push(this.src || "");
        setTimeout(() => {
          if (typeof this.onended === "function") this.onended(new Event("ended"));
        }, 40);
        return Promise.resolve();
      };
    }
  });
  await navPage.locator(".tile-typing-btn").first().click();
  await navPage.waitForSelector("input.tile-typing-input", { timeout: 15_000 });
  await navPage.locator("input.tile-typing-input").first().fill("apple");
  await navPage.waitForTimeout(1100);
  const msState = await navPage.evaluate(() => ({
    played: [...(window.__playedUrls || [])],
    bannerCount: document.querySelectorAll(".quick-milestone, .atlas-milestone-wrap").length,
  }));
  await navPage.evaluate(() => {
    const prev = window.__savedProgressBeforeMs;
    if (prev !== null && prev !== undefined) localStorage.setItem("word-atlas:v2:word-atlas-open", prev);
  });
  check(
    "Completing the 10th new word plays bac-ho-10-chu.mp3 automatically with zero milestone popup banner",
    Boolean(msState.played.some((u) => u.includes("bac-ho-10-chu.mp3")) && msState.bannerCount === 0),
    JSON.stringify(msState),
  );

  // Verify legacy #/arena and #/about hashes fall back cleanly to Today instead of crashing
  await navPage.goto(`${url}/#/about`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".today-head", { timeout: 30_000 });
  check("Legacy #/about route falls back cleanly to Today with zero errors", (await navPage.locator(".today-head").count()) === 1 && navErrors.length === 0, navErrors.join(" | "));
  await navPage.goto(`${url}/#/arena`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".today-head", { timeout: 30_000 });
  check("Legacy #/arena route falls back cleanly to Today with zero errors", (await navPage.locator(".today-head").count()) === 1 && navErrors.length === 0, navErrors.join(" | "));

  // Verify non-secret data-word-atlas-today summary on #/ and #/me with seeded progress
  await navPage.goto(`${url}/#/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".goal-today-summary[data-word-atlas-today]", { timeout: 15_000 });
  const todayAttrs = await navPage.evaluate(() => {
    const el = document.querySelector(".goal-today-summary");
    const main = document.querySelector("main#main");
    const cta = document.querySelector(".almanac-cta-main");
    if (!el || !main) return null;
    const raw = el.getAttribute("data-word-atlas-today");
    return {
      parsed: raw ? JSON.parse(raw) : null,
      mainHasAttr: Boolean(main.getAttribute("data-word-atlas-today")),
      ariaLabel: el.getAttribute("aria-label") || "",
      text: (el.textContent || "").trim(),
      ctaText: (cta?.textContent || "").trim(),
      todayHasFsrs: (main.textContent || "").includes("FSRS"),
    };
  });
  check(
    "Today main CTA reads Học từ mới without FSRS jargon",
    Boolean(todayAttrs && todayAttrs.ctaText === "Học từ mới" && todayAttrs.todayHasFsrs === false),
    JSON.stringify({ ctaText: todayAttrs?.ctaText, todayHasFsrs: todayAttrs?.todayHasFsrs }),
  );
  check(
    "Home exposes non-secret data-word-atlas-today JSON and syncs Atlas passes to streak",
    Boolean(
      todayAttrs &&
      todayAttrs.mainHasAttr &&
      todayAttrs.parsed &&
      typeof todayAttrs.parsed.date === "string" &&
      todayAttrs.parsed.newCount >= 1 &&
      todayAttrs.parsed.reviewCount >= 1 &&
      todayAttrs.parsed.correctCount >= 1 &&
      typeof todayAttrs.parsed.dueRemaining === "number" &&
      todayAttrs.parsed.streak >= 1 &&
      todayAttrs.parsed.totalLearned >= 1 &&
      todayAttrs.ariaLabel.includes(todayAttrs.parsed.date) &&
      todayAttrs.text.length > 10,
    ),
    JSON.stringify(todayAttrs),
  );

  await navPage.goto(`${url}/#/me`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navPage.waitForSelector(".almanac-settings-drawer[open] .daily-sync-strip[data-word-atlas-today]", { timeout: 15_000 });
  const meStatsText = ((await navPage.locator(".stat-strip").first().textContent()) || "").trim();
  const meSummaryJson = await navPage.locator(".daily-sync-strip").first().getAttribute("data-word-atlas-today");
  const meSummaryParsed = meSummaryJson ? JSON.parse(meSummaryJson) : null;
  check(
    "Legacy #/me link opens merged Cài đặt & Đồng bộ inside Tiến độ with non-zero learned count",
    Boolean(meSummaryParsed && meSummaryParsed.totalLearned >= 1 && meStatsText.includes("Đã học")),
    `meStats=${meStatsText.replace(/\s+/g, " ").slice(0, 80)}`,
  );
  await navCtx.close();

  // Verify AmbiencePicker "Nhạc của bạn" opens, adds URL track cleanly, and fits on 390px mobile
  const ambCtx = await newIsolatedContext(browser, { width: 390, height: 844 });
  const ambPage = await ambCtx.newPage();
  const ambErrors = [];
  ambPage.on("pageerror", (e) => ambErrors.push(e.message));
  await ambPage.goto(`${url}/#/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await ambPage.waitForSelector(".amb-btn, .onboard-tour", { timeout: 30_000 });
  if (await ambPage.locator(".onboard-tour").count()) await ambPage.locator(".onboard-tour .tour-skip").click();
  await ambPage.locator(".amb-btn").click();
  await ambPage.waitForSelector('.amb-tabs [role="tab"]', { timeout: 10_000 });
  await ambPage.locator('.amb-tabs [role="tab"]').nth(1).click();
  await ambPage.waitForSelector(".amb-url-input", { timeout: 10_000 });
  await ambPage.locator(".amb-url-input").fill("https://example.com/study-lofi.mp3");
  await ambPage.locator(".amb-url-add").click();
  await ambPage.waitForSelector(".amb-track", { timeout: 10_000 });
  const popFit = await ambPage.evaluate(() => {
    const r = document.querySelector(".amb-pop")?.getBoundingClientRect();
    return r ? { left: Math.round(r.left), right: Math.round(r.right), vw: document.documentElement.clientWidth } : null;
  });
  check("Custom music tab adds track and fits 390px viewport", !!popFit && popFit.left >= 0 && popFit.right <= popFit.vw + 1 && ambErrors.length === 0, JSON.stringify(popFit));
  await ambCtx.close();

  // Verify Option A history reveal stays compact by default, expands cleanly on click, and links over HTTPS
  const histCtx = await newIsolatedContext(browser, { width: 390, height: 844 });
  const histPage = await histCtx.newPage();
  const histErrors = [];
  histPage.on("pageerror", (e) => histErrors.push(e.message));
  await histPage.goto(`${url}/#/atlas?q=declare`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await histPage.waitForSelector(".tile, .onboard-tour", { timeout: 60_000 });
  if (await histPage.locator(".onboard-tour").count()) await histPage.locator(".onboard-tour .tour-skip").click();
  await histPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  await histPage.locator(".tile-typing-btn").first().click();
  await histPage.waitForSelector("input.tile-typing-input", { timeout: 20_000 });
  await histPage.locator("input.tile-typing-input").first().fill("declare");
  await histPage.waitForSelector(".history-caption-reveal", { timeout: 10_000 });
  const histMetrics = await histPage.evaluate(() => {
    const det = document.querySelector(".history-caption-reveal");
    const card = document.querySelector(".tile");
    if (!det || !card) return null;
    const sum = det.querySelector("summary");
    const dr = det.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    return {
      initiallyOpen: det.hasAttribute("open"),
      collapsedH: Math.round(dr.height),
      overflowRight: Math.round(dr.right - cr.right),
      summaryText: (sum?.textContent || "").replace(/\s+/g, " ").trim(),
    };
  });
  await histPage.locator(".history-caption-reveal summary").click();
  const histExpanded = await histPage.evaluate(() => {
    const det = document.querySelector(".history-caption-reveal");
    const a = det?.querySelector("a");
    return {
      open: Boolean(det?.hasAttribute("open")),
      hasWhy: Boolean(det?.textContent?.includes("Vì sao diễn ra:")),
      href: a?.getAttribute("href") || "",
    };
  });
  check(
    "History event reveal starts compact (<=96px), fits 390px card, expands to Event + Why + HTTPS source",
    Boolean(
      histMetrics &&
      !histMetrics.initiallyOpen &&
      histMetrics.collapsedH <= 96 &&
      histMetrics.overflowRight <= 1 &&
      histExpanded.open &&
      histExpanded.hasWhy &&
      histExpanded.href.startsWith("https://") &&
      histErrors.length === 0,
    ),
    JSON.stringify({ histMetrics, histExpanded, histErrors }),
  );
  // Verify relic/memorial photoKind + photoDate pill renders inside Chi tiết on a real relic card (jet)
  await histPage.goto(`${url}/#/atlas?q=jet`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await histPage.waitForSelector('.tile[data-sentences-ready="1"]', { timeout: 60_000 });
  await histPage.locator(".tile-typing-btn").first().click();
  await histPage.waitForSelector("input.tile-typing-input", { timeout: 20_000 });
  await histPage.locator("input.tile-typing-input").first().fill("jet");
  await histPage.waitForSelector(".history-caption-reveal", { timeout: 10_000 });
  await histPage.locator(".history-caption-reveal summary").click();
  const relicKind = await histPage.evaluate(() => {
    const k = document.querySelector(".history-caption-kind");
    return {
      text: (k?.textContent || "").trim(),
      visible: Boolean(k && k.getBoundingClientRect().height > 0),
    };
  });
  check(
    "Relic card (jet) displays transparent photoKind + photoDate pill inside expanded Chi tiết",
    Boolean(relicKind.visible && relicKind.text.includes("Hiện vật thật") && relicKind.text.includes("08/10/2007") && histErrors.length === 0),
    JSON.stringify({ relicKind, histErrors }),
  );

  // Verify word detail sheet (#/atlas?w=airplane) renders expanded history explanation + provenance source link
  await histPage.goto(`${url}/#/atlas?w=airplane`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await histPage.waitForSelector(".entry-detail .entry-history-caption", { timeout: 15_000 });
  const detailHist = await histPage.evaluate(() => {
    const det = document.querySelector(".entry-detail .entry-history-caption");
    const art = document.querySelector(".entry-detail .entry-art");
    const a = det?.querySelector("a");
    if (!det || !art) return null;
    const dr = det.getBoundingClientRect();
    const ar = art.getBoundingClientRect();
    return {
      open: det.hasAttribute("open"),
      text: (det.textContent || "").replace(/\s+/g, " ").trim(),
      href: a?.getAttribute("href") || "",
      overflowRight: Math.round(dr.right - ar.right),
    };
  });
  check(
    "Word detail sheet (airplane) renders open historical explanation, cause, and HTTPS source link",
    Boolean(
      detailHist &&
      detailHist.open &&
      detailHist.text.includes("Sự kiện:") &&
      detailHist.text.includes("Vì sao diễn ra:") &&
      detailHist.text.includes("Truy nguồn:") &&
      detailHist.text.includes("Mường Thanh") &&
      detailHist.href.startsWith("https://") &&
      detailHist.overflowRight <= 1 &&
      histErrors.length === 0,
    ),
    JSON.stringify({ detailHist, histErrors }),
  );
  await histCtx.close();
} finally {
  await browser.close();
  server?.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  for (const f of failed) console.log(`  FAIL ${f.name}${f.detail ? ` - ${f.detail}` : ""}`);
  process.exit(1);
}
console.log("UI CHECK OK");
