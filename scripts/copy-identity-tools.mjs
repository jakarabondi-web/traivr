#!/usr/bin/env node
/**
 * Copies the face-comparison models, ID text reader and PDF reader into public/, so
 * the review desk loads them from this site and no photo or request goes to a
 * third party. Copied at build instead of committed: they are ~25MB of
 * published npm files, pinned by package-lock.json.
 */
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const modules = join(root, "node_modules");
const out = join(root, "public", "vendor", "identity");

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "faces"), { recursive: true });
mkdirSync(join(out, "text"), { recursive: true });

for (const model of ["ssd_mobilenetv1_model", "face_landmark_68_model", "face_recognition_model", "tiny_face_detector_model"]) {
  for (const suffix of [".bin", "-weights_manifest.json"]) {
    cpSync(join(modules, "@vladmandic/face-api/model", model + suffix), join(out, "faces", model + suffix));
  }
}
cpSync(join(modules, "tesseract.js/dist/worker.min.js"), join(out, "text/worker.min.js"));
for (const build of ["lstm", "simd-lstm", "relaxedsimd-lstm"]) {
  cpSync(join(modules, `tesseract.js-core/tesseract-core-${build}.wasm.js`), join(out, `text/tesseract-core-${build}.wasm.js`));
}
cpSync(join(modules, "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"), join(out, "text/eng.traineddata.gz"));
mkdirSync(join(out, "pdf"), { recursive: true });
cpSync(join(modules, "pdfjs-dist/legacy/build/pdf.worker.min.mjs"), join(out, "pdf/pdf.worker.min.mjs"));
console.log("ℹ Identity review tools copied to public/vendor/identity");
