import { createRequire } from "node:module";
import { copyFileSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const reader = require.resolve("tesseract.js");
const core = dirname(createRequire(reader).resolve("tesseract.js-core"));
const output = join(process.cwd(), "public", "vehicle-reader");
mkdirSync(output, { recursive: true });
const vision = dirname(require.resolve("@mediapipe/tasks-vision"));
const files = [
  join(process.cwd(), "vendor", "vehicle-reader", "efficientdet_lite0.tflite"),
  join(vision, "LICENSE"),
  join(vision, "NOTICE"),
  ...[
    "vision_wasm_internal.js",
    "vision_wasm_internal.wasm",
    "vision_wasm_module_internal.js",
    "vision_wasm_module_internal.wasm",
  ].map((file) => join(vision, "wasm", file)),
  require.resolve("pdfjs-dist/build/pdf.worker.min.mjs"),
  require.resolve("tesseract.js/dist/worker.min.js"),
  ...["", "simd-", "relaxedsimd-"].map((prefix) =>
    join(core, "tesseract-core-" + prefix + "lstm.wasm.js"),
  ),
  ...["eng", "ara"].map((lang) =>
    require.resolve(
      "@tesseract.js-data/" +
        lang +
        "/4.0.0_best_int/" +
        lang +
        ".traineddata.gz",
    ),
  ),
];
for (const file of files) copyFileSync(file, join(output, basename(file)));
