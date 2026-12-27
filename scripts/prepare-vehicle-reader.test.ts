// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { expect, test } from "vitest";
import { prepareVehicleReader } from "./prepare-vehicle-reader.mjs";

const require = createRequire(import.meta.url);

test("copies the pinned reader assets and their redistributable notices", () => {
  const output = mkdtempSync(join(tmpdir(), "autoflow-vehicle-reader-"));
  try {
    prepareVehicleReader(output);
    const files = readdirSync(output, { recursive: true, withFileTypes: true });
    const outputs = files.filter((entry) => entry.isFile());
    const outputNames = outputs.map((entry) =>
      relative(output, join(entry.parentPath, entry.name)).split(sep).join("/"),
    );
    expect(outputNames.sort()).toEqual([
      "LICENSE",
      "NOTICE",
      "ara.traineddata.gz",
      "efficientdet_lite0.tflite",
      "eng.traineddata.gz",
      "licenses/README.md",
      "licenses/buffer-6.0.3.txt",
      "licenses/efficientdet-lite0.txt",
      "licenses/ieee754-1.2.1.txt",
      "licenses/pdfjs-dist.txt",
      "licenses/regenerator-runtime-0.13.11.txt",
      "licenses/tessdata-best-APACHE-2.0.txt",
      "licenses/tesseract.js-core.txt",
      "licenses/tesseract.js.txt",
      "licenses/zlibjs-0.3.1.txt",
      "pdf.worker.min.mjs",
      "tesseract-core-lstm.wasm.js",
      "tesseract-core-relaxedsimd-lstm.wasm.js",
      "tesseract-core-simd-lstm.wasm.js",
      "vision_wasm_internal.js",
      "vision_wasm_internal.wasm",
      "vision_wasm_module_internal.js",
      "vision_wasm_module_internal.wasm",
      "worker.min.js",
      "worker.min.js.LICENSE.txt",
    ]);
    expect(outputs.every((entry) => statSync(join(entry.parentPath, entry.name)).size > 0)).toBe(true);

    for (const lang of ["ara", "eng"]) {
      const source = require.resolve(
        `@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`,
      );
      expect(readFileSync(join(output, `${lang}.traineddata.gz`)).equals(readFileSync(source))).toBe(true);
    }

    const workerNotice = "worker.min.js.LICENSE.txt";
    expect(readFileSync(join(output, workerNotice), "utf8")).toBe(
      readFileSync(require.resolve(`tesseract.js/dist/${workerNotice}`), "utf8"),
    );
    expect(readFileSync(join(output, "licenses", "pdfjs-dist.txt"), "utf8")).toBe(
      readFileSync(require.resolve("pdfjs-dist/LICENSE"), "utf8"),
    );
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});
