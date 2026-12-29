#!/usr/bin/env node
/**
 * Deterministic documentation-consistency gate for tu_hoc_ngoai_ngu.
 * Fails when removed features, legacy repo URLs, or stale launcher/test claims
 * creep back into public docs or the local control prompt.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const LEGACY_CMD = new RegExp(["ban_do", "_tieng_anh\\.cmd"].join(""), "i");
const LEGACY_REPO = new RegExp(["word-atlas", "_VietNam"].join(""), "i");
const CTRL_DIR = ["dan", "_chu"].join("");

const CHECKS = [
  {
    file: "README.md",
    required: [
      "https://xinchaotamhon.github.io/tu-hoc-ngoai-ngu/",
      "Tiến độ",
      "Học và làm",
      "Ôn tập nhanh",
      "CC BY 4.0",
    ],
    forbidden: [
      LEGACY_REPO,
      /0xlei\.tech/i,
      /Đấu trường/,
      /Whisper tiny/i,
      /Bản đồ sao 3D/,
      /Luyện đặt câu theo 17 khung/,
      /Hôm nay & Luyện câu/,
    ],
  },
  {
    file: "README.en.md",
    required: [
      "https://xinchaotamhon.github.io/tu-hoc-ngoai-ngu/",
      "CC BY 4.0",
      "designfuchen/word-atlas",
    ],
    forbidden: [
      /0xlei\.tech/i,
      /WeChat/i,
      /简体中文/,
      LEGACY_REPO,
      /内测/,
    ],
  },
  {
    file: "THIRD_PARTY_NOTICES.md",
    required: [
      "designfuchen/word-atlas",
      "CC BY 4.0",
    ],
    forbidden: [
      /public\/asr\/models\/whisper-tiny\.en/i,
      /public\/asr\/transformers\.min\.js/i,
      LEGACY_REPO,
    ],
  },
  {
    file: `${CTRL_DIR}/system_prompt.md`,
    required: [
      "tu_hoc_ngoai_ngu.cmd",
      "Tiến độ",
      "Học và làm",
      "check-docs.mjs",
    ],
    forbidden: [
      LEGACY_REPO,
      LEGACY_CMD,
      /85` tests today/i,
      /NN2-POLAROID/,
      /Hôm nay & Luyện câu/,
    ],
  },
];

const errors = [];

for (const spec of CHECKS) {
  const full = path.join(root, spec.file);
  if (!fs.existsSync(full)) {
    if (spec.file.startsWith(`${CTRL_DIR}/`)) continue; // stripped in public exports
    errors.push(`MISSING: ${spec.file}`);
    continue;
  }
  const text = fs.readFileSync(full, "utf8");
  for (const req of spec.required) {
    if (!text.includes(req)) {
      errors.push(`${spec.file}: missing required text "${req}"`);
    }
  }
  for (const rx of spec.forbidden) {
    const match = text.match(rx);
    if (match) {
      errors.push(`${spec.file}: contains stale reference "${match[0]}" (pattern ${rx})`);
    }
  }
}

if (errors.length > 0) {
  console.error("[check-docs] FAIL:\n" + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}

console.log(`DOCS CHECK OK (${CHECKS.length} files checked)`);
