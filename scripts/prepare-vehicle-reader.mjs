import { createRequire } from "node:module";
import { copyFileSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { prepareAssistantSpeech } from "./prepare-assistant-speech.mjs";
import { isRunDirectly } from "./contractSkew/runDirectly.mjs";

export function prepareVehicleReader(output = join(process.cwd(), "public", "vehicle-reader")) {
  const require = createRequire(import.meta.url);
  const reader = require.resolve("tesseract.js");
  const core = dirname(createRequire(reader).resolve("tesseract.js-core"));
  const vendor = join(process.cwd(), "vendor", "vehicle-reader");
  mkdirSync(output, { recursive: true });
  const vision = dirname(require.resolve("@mediapipe/tasks-vision"));
  const files = [
    join(vendor, "efficientdet_lite0.tflite"),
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
    require.resolve("tesseract.js/dist/worker.min.js.LICENSE.txt"),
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

  const licenses = join(output, "licenses");
  mkdirSync(licenses, { recursive: true });
  const notices = {
    "README.md": join(vendor, "README.md"),
    "pdfjs-dist.txt": require.resolve("pdfjs-dist/LICENSE"),
    "tesseract.js.txt": require.resolve("tesseract.js/LICENSE.md"),
    "tesseract.js-core.txt": join(core, "LICENSE"),
    "tessdata-best-APACHE-2.0.txt": join(vendor, "LICENSE"),
    "efficientdet-lite0.txt": join(vendor, "LICENSE"),
    "buffer-6.0.3.txt": join(vendor, "notices", "buffer-6.0.3.txt"),
    "ieee754-1.2.1.txt": join(vendor, "notices", "ieee754-1.2.1.txt"),
    "regenerator-runtime-0.13.11.txt": join(vendor, "notices", "regenerator-runtime-0.13.11.txt"),
    "zlibjs-0.3.1.txt": join(vendor, "notices", "zlibjs-0.3.1.txt"),
  };
  for (const [name, file] of Object.entries(notices)) {
    copyFileSync(file, join(licenses, name));
  }
}

// Shared predev/prebuild entry point for browser recognition assets.
if (isRunDirectly(import.meta.url)) {
  prepareVehicleReader();
  await prepareAssistantSpeech();
}
