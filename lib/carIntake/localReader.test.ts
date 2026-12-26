import { afterEach, expect, it, vi } from "vitest";
import { readLicense, suggestions } from "./localReader";
import { vehicleCells } from "./licenseGrid";

const { createWorker } = vi.hoisted(() => ({ createWorker: vi.fn() }));
vi.mock("tesseract.js", () => ({ createWorker, OEM: { LSTM_ONLY: 1 }, PSM: { SINGLE_LINE: 7 } }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  createWorker.mockReset();
});

function licenceFixture() {
  const width = 720;
  const height = 980;
  const data = new Uint8ClampedArray(width * height * 4);
  for (const y of [370, 393, 417, 724, 755]) {
    for (let x = 80; x <= 642; x++) data[4 * (width * y + x) + 3] = 255;
  }
  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          canvas,
          drawImage: vi.fn(),
          fillRect: vi.fn(),
          getImageData: () => ({ width, height, data }),
        }),
      };
      return canvas;
    },
  });
  vi.stubGlobal("createImageBitmap", async () => ({ width, height, close: vi.fn() }));
  vi.stubGlobal("location", { origin: "https://dealer.example" });
  return new File(["synthetic"], "licence.png", { type: "image/png" });
}

it("only offers vehicle cells and omits an uncertain VIN, an unreadable fuel and a zero engine", () => {
  const cell = (text: string, confidence = 92) => ({ text, confidence });
  const raw = {
    make: cell("CHANGAN"),
    model: cell("E-star"),
    year: cell("2022"),
    seats: cell("5"),
    engine: cell("0"),
    vin: cell("1M8GDM9AXKP042788", 10),
    fuel: cell("??"),
    owner: cell("Owner"),
    address: cell("Address"),
    expiry: cell("2027"),
  };
  expect(suggestions(raw)).toEqual({
    make: "CHANGAN",
    model: "E-star",
    year: 2022,
    fields: [{ code: 43, value: "5" }],
  });
  expect(suggestions({ ...raw, fuel: cell("كهرباء") }).fuelType).toBe(
    "Electric",
  );
  expect(suggestions({ ...raw, fuel: cell("كهزياء", 42) }).fuelType).toBe(
    "Electric",
  );
  expect(
    suggestions({ ...raw, fuel: cell("كهزياء", 0) }).fuelType,
  ).toBeUndefined();
});
it("requires the registration layout and crops below the owner rows", () => {
  const data = new Uint8ClampedArray(720 * 980 * 4);
  expect(vehicleCells({ width: 720, height: 980, data })).toBeNull();
  for (const y of [370, 393, 417, 724, 755]) {
    for (let x = 80; x <= 642; x++) data[4 * (720 * y + x) + 3] = 255;
  }
  const boxes = vehicleCells({ width: 720, height: 980, data });
  expect(boxes?.year.y).toBeGreaterThan(490);
  expect(
    Object.values(boxes ?? {}).every(
      (box) => box.y > 417 && box.y + box.h < 700,
    ),
  ).toBe(true);
});

it("reports a language worker error even if the startup promise stays pending", async () => {
  createWorker.mockImplementation((_language, _oem, options: { errorHandler: () => void }) => {
    options.errorHandler();
    return new Promise<never>(() => {});
  });
  const file = licenceFixture();
  await expect(readLicense(file, new AbortController().signal)).rejects.toThrow("Licence reading stopped");
});

it("ends stalled recognition and terminates the available worker", async () => {
  vi.useFakeTimers();
  const terminate = vi.fn().mockResolvedValue(undefined);
  const recognize = vi.fn(() => new Promise<never>(() => {}));
  const recognizing = Promise.withResolvers<void>();
  recognize.mockImplementationOnce(() => {
    recognizing.resolve();
    return new Promise<never>(() => {});
  });
  createWorker.mockResolvedValue({ recognize, terminate, setParameters: vi.fn().mockResolvedValue(undefined) });
  const reading = readLicense(licenceFixture(), new AbortController().signal);
  const outcome = expect(reading).rejects.toThrow("Licence reading stopped");
  await recognizing.promise;
  await vi.advanceTimersByTimeAsync(60_000);
  await outcome;
  expect(terminate).toHaveBeenCalledOnce();
});

it("terminates a late worker when the employee cancels during startup", async () => {
  const worker = { recognize: vi.fn(), terminate: vi.fn().mockResolvedValue(undefined) };
  const startup = Promise.withResolvers<typeof worker>();
  const starting = Promise.withResolvers<void>();
  createWorker.mockImplementation(() => {
    starting.resolve();
    return startup.promise;
  });
  const controller = new AbortController();
  const outcome = expect(readLicense(licenceFixture(), controller.signal))
    .rejects.toThrow("Licence reading stopped");
  await starting.promise;
  controller.abort();
  await outcome;
  startup.resolve(worker);
  await startup.promise;

  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(worker.recognize).not.toHaveBeenCalled();
});
