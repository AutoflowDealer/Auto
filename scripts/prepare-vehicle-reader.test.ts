// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { prepareVehicleReader } from "./prepare-vehicle-reader.mjs";

const require = createRequire(import.meta.url);

test("copies the pinned reader assets and their redistributable notices", () => {
  const output = mkdtempSync(join(tmpdir(), "autoflow-vehicle-reader-"));
  try {
    prepareVehicleReader(output);
    const files = readdirSync(output, { recursive: true, withFileTypes: true });
    const outputs = files.filter((entry) => entry.isFile());
    expect(outputs).toHaveLength(25);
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
