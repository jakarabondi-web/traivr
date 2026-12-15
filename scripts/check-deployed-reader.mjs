#!/usr/bin/env node
/**
 * Runs the ID text reader with only the files the deployment will contain.
 * It once worked on every developer machine and hung on the live site because
 * a package was missing there, so the build now stops if that happens again.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const root = process.cwd();
const page = join(root, ".next/server/app/trainer/verification/page.js.nft.json");
const out = mkdtempSync(join(tmpdir(), "reader-"));
try {
  for (const file of JSON.parse(readFileSync(page, "utf8")).files) {
    const from = resolve(dirname(page), file);
    const path = relative(root, from);
    if (path.startsWith("..") || !/^node_modules\/(tesseract|@tesseract|sharp|@img|detect-libc|semver|bmp-js|idb-keyval|is-url|node-fetch|whatwg-url|tr46|webidl|regenerator|wasm-feature|zlibjs|opencollective)/.test(path)) continue;
    mkdirSync(dirname(join(out, path)), { recursive: true });
    cpSync(from, join(out, path), { dereference: true });
  }
  const program = `
    const { createWorker } = require("tesseract.js"); const sharp = require("sharp");
    (async () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="160"><rect width="900" height="160" fill="white"/><rect x="60" y="40" width="30" height="80"/><rect x="60" y="90" width="80" height="30"/></svg>';
      const picture = await sharp(Buffer.from(svg)).png().toBuffer();
      const w = await createWorker("eng", 1, { langPath: require("path").resolve("node_modules/@tesseract.js-data/eng/4.0.0_best_int"), cacheMethod: "none", gzip: true, errorHandler: (e) => { console.error(e); process.exit(1); } });
      const { data } = await w.recognize(picture); await w.terminate();
      console.log("read", JSON.stringify(data.text.trim())); process.exit(0);
    })().catch((e) => { console.error(e); process.exit(1); });`;
  const run = spawnSync(process.execPath, ["-e", program], { cwd: out, timeout: 60_000, encoding: "utf8" });
  if (run.status !== 0) {
    console.error("✖ The ID reader would not run on the deployed site:\n" + (run.stderr || "timed out").slice(0, 1500));
    process.exit(1);
  }
  console.log("✓ ID reader runs with only the deployed files");
} finally {
  rmSync(out, { recursive: true, force: true });
}
