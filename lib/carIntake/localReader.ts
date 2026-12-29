import { vehicleCells, type Box } from "./licenseGrid";
import type { Worker as OcrWorker } from "tesseract.js";
import type { CarGuess } from "./fields";
import { validateVinChecksum } from "../vinHelpers";

const assets = "/vehicle-reader/";
function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.round(w);
  c.height = Math.round(h);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, w, h);
  return ctx;
}

async function page(file: File, license: boolean) {
  if (!file.size || file.size > 10 * 1024 * 1024)
    throw new Error("Invalid size");
  if (license && file.type === "application/pdf") {
    const pdf = await import("pdfjs-dist");
    pdf.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.min.mjs";
    const task = pdf.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      useWasm: false,
      disableFontFace: true,
      maxImageSize: 24000000,
      enableXfa: false,
    });
    try {
      const doc = await task.promise;
      const first = await doc.getPage(1);
      const view = first.getViewport({ scale: 1 });
      if (view.height > view.width * 2.6 || view.width < 1)
        throw new Error("Page unsupported");
      const viewport = first.getViewport({ scale: 1250 / view.width });
      const ctx = canvas(viewport.width, viewport.height);
      await first.render({ canvas: ctx.canvas, viewport }).promise;
      return ctx;
    } finally {
      await task.destroy();
    }
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Unsupported");
  const src = await createImageBitmap(file);
  try {
    if (src.width * src.height > 24000000) throw new Error("Too large");
    const scale = Math.min(
      1,
      (license ? 1800 : 1200) / Math.max(src.width, src.height),
    );
    const ctx = canvas(src.width * scale, src.height * scale);
    ctx.drawImage(src, 0, 0, ctx.canvas.width, ctx.canvas.height);
    return ctx;
  } finally {
    src.close();
  }
}
function grid(ctx: CanvasRenderingContext2D) {
  return vehicleCells(
    ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height),
  );
}
export async function carPhoto(file: File) {
  const ctx = await page(file, false);
  if (grid(ctx)) throw new Error("Use the licence reader");
  const {localCarCrop}=await import("./vehiclePhoto");
  const car=await localCarCrop(ctx.canvas);
  return car.toDataURL("image/jpeg", 0.8).split(",")[1];
}

function crop(src: HTMLCanvasElement, { x, y, w, h }: Box, scale: number) {
  const dst = canvas(w * scale + 24, h * scale + 24);
  dst.drawImage(src, x, y, w, h, 12, 12, w * scale, h * scale);
  return dst.canvas;
}
type Cell = keyof NonNullable<ReturnType<typeof vehicleCells>>;
type Readings = Partial<Record<Cell, { text: string; confidence: number }>>;
const OCR_LANGUAGE_TIMEOUT_MS = 60_000;

async function runOcrLanguage(
  signal: AbortSignal,
  start: (onError: () => void) => Promise<OcrWorker>,
  recognize: (worker: OcrWorker) => Promise<void>,
) {
  signal.throwIfAborted();
  let worker: OcrWorker | undefined;
  let stopped = false;
  let rejectFailure: (reason: Error) => void = () => {};
  // A language-load failure can reach errorHandler without settling createWorker.
  const failure = new Promise<never>((_, reject) => { rejectFailure = reject; });
  const stop = () => {
    stopped = true;
    rejectFailure(new Error("Licence reading stopped"));
  };
  const timer = setTimeout(stop, OCR_LANGUAGE_TIMEOUT_MS);
  signal.addEventListener("abort", stop, { once: true });

  async function read() {
    const ready = await start(stop);
    if (stopped) {
      await ready.terminate();
      return;
    }
    worker = ready;
    await recognize(ready);
  }

  try {
    await Promise.race([failure, read()]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    await worker?.terminate();
  }
}

// A single misread glyph in a long dictionary word can still be shown as a suggestion.
function dictionary(value: string, words: string[]) {
  // OCR often shifts the dots on otherwise identical Arabic letter shapes.
  const shape = (s: string) => s.replace(/ز/g, "ر").replace(/[بتثي]/g, "ب");
  const sameShape = words.filter((w) => shape(w) === shape(value));
  if (sameShape.length === 1) return sameShape[0];
  const exact = words.find((w) => w === value);
  if (exact || value.length < 6) return exact;
  const near = words.filter(
    (w) =>
      w.length === value.length &&
      [...w].filter((c, i) => value[i] !== c).length === 1,
  );
  return near.length === 1 ? near[0] : undefined;
}
export function suggestions(parts: Readings): CarGuess {
  const read = (key: Cell, min = 0) =>
    (parts[key]?.confidence ?? -1) >= min
      ? (parts[key]?.text.trim() ?? "")
      : "";
  const result: CarGuess = { fields: [] };
  for (const k of ["make", "model"] as const) {
    const value = read(k, 35);
    if (
      /^[a-zA-Z0-9][a-zA-Z0-9 +.-]{0,29}$/.test(value) &&
      /[A-Za-z]/.test(value)
    )
      result[k] = value;
  }
  const year = Number(read("year", 65));
  if (
    Number.isInteger(year) &&
    year >= 1900 &&
    year <= new Date().getFullYear() + 1
  )
    result.year = year;
  const vin = read("vin", 85);
  if (validateVinChecksum(vin)) result.vin = vin;
  const plate = read("plate", 65);
  if (/^\d{1,2}-\d{1,5}$/.test(plate))
    result.fields.push({ code: 47, value: plate });
  if (/^[1-9]$/.test(read("seats")))
    result.fields.push({ code: 43, value: read("seats") });
  if (/^[1-9]\d{2,4}$/.test(read("engine", 65)))
    result.fields.push({ code: 44, value: read("engine") });
  const fuel = dictionary(read("fuel", 35).replace(/\s/g, ""), [
    "كهرباء",
    "بنزين",
    "ديزل",
    "هايبرد",
  ]);
  const match = [
    ["كهرباء", "Electric"],
    ["بنزين", "Gasoline"],
    ["ديزل", "Diesel"],
    ["هايبرد", "Hybrid"],
  ].find(([name]) => fuel === name);
  if (match) result.fuelType = match[1];
  const colors = [
    "اخضر",
    "احمر",
    "ازرق",
    "ابيض",
    "اسود",
    "فضي",
    "رمادي",
    "بني",
    "ذهبي",
    "اصفر",
    "برتقالي",
    "بيج",
  ];
  const color = dictionary(
    read("color", 35).replace(/[إآأ]/g, "ا"),
    colors.flatMap((c) => [c, c + " ميتالك"]),
  );
  if (color) result.color = color;
  return result;
}

export async function readLicense(file: File, signal: AbortSignal) {
  const ctx = await page(file, true);
  const boxes = grid(ctx);
  if (!boxes) throw new Error("Unknown layout");
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  const base = location.origin + assets;
  const parts: Readings = {};
  for (const lang of ["eng", "ara"]) {
    await runOcrLanguage(
      signal,
      (errorHandler) => createWorker(lang, OEM.LSTM_ONLY, {
        langPath: base.slice(0, -1),
        corePath: base.slice(0, -1),
        workerPath: base + "worker.min.js",
        workerBlobURL: false,
        cacheMethod: "none",
        gzip: true,
        errorHandler,
      }),
      async (worker) => {
        for (const key of Object.keys(boxes) as Cell[]) {
          if (["color", "fuel"].includes(key) !== (lang === "ara")) continue;
          signal.throwIfAborted();
          const whitelist =
            key === "fuel"
              ? "كهرباءديزلنبزيتغاهجن "
              : key === "vin"
                ? "0123456789ABCDEFGHJKLMNPRSTUVWXYZ"
                : ["year", "plate", "engine", "seats"].includes(key)
                  ? "0123456789-"
                  : "";
          await worker.setParameters({
            tessedit_pageseg_mode: PSM.SINGLE_LINE,
            tessedit_char_whitelist: whitelist,
          });
          const { data } = await worker.recognize(
            crop(ctx.canvas, boxes[key], key === "fuel" ? 6 : 4),
          );
          parts[key] = { text: data.text, confidence: data.confidence };
        }
      },
    );
  }
  return suggestions(parts);
}
