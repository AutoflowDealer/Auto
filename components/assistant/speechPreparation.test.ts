import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { prepareSpeech, waitForSpeechPreparation } from "./speechPreparation";
import { speechFiles } from "../../scripts/prepare-assistant-speech.mjs";

const access = vi.fn();
const request = vi.fn<typeof fetch>();
const loaded = new Set<string>();
const cache = {
  match: vi.fn(async (url: string) => loaded.has(url) ? { ok: true } : undefined),
  put: vi.fn(async (url: string) => { loaded.add(url); }),
};
const open = vi.fn(async () => cache);
const lock = vi.fn(async (_key: string, _options: LockOptions, fn: () => Promise<void>) => fn());

beforeEach(() => {
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: access }, locks: { request: lock } });
  vi.stubGlobal("MediaRecorder", class {});
  vi.stubGlobal("Worker", class {});
  vi.stubGlobal("OfflineAudioContext", class {});
  vi.stubGlobal("caches", { open });
  vi.stubGlobal("fetch", request.mockResolvedValue(new Response("asset")));
});

afterEach(() => {
  loaded.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const wait = () => waitForSpeechPreparation(new AbortController().signal);

test("uses the worker's own cache, checks build digests and skips every hit on a second login", async () => {
  const stop = prepareSpeech();
  await wait();
  expect(open).toHaveBeenCalledWith("transformers-cache");
  expect(lock).toHaveBeenCalledOnce();
  const assets = speechFiles.filter(file => file.name.startsWith("whisper-large-v3-turbo/") || file.name.endsWith(".wasm"));
  expect(assets).toHaveLength(8);
  for (const {name, sha256} of assets) {
    const path = "/assistant-asr-v1/" + name;
    expect(loaded.has(path)).toBe(true);
    expect(request).toHaveBeenCalledWith(path, expect.objectContaining({
      mode: "same-origin", redirect: "error", integrity: "sha256-" + Buffer.from(sha256, "hex").toString("base64"),
    }));
  }
  stop?.();
  prepareSpeech();
  await wait();
  expect(request).toHaveBeenCalledTimes(8);
  expect(access).not.toHaveBeenCalled();
});

test("can resume after a failed asset and never persists an error page", async () => {
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: access } });
  request.mockResolvedValueOnce(new Response("asset")).mockResolvedValueOnce(new Response("", { status: 503 }));
  prepareSpeech();
  await wait();
  expect(loaded.size).toBe(1);
  prepareSpeech();
  await wait();
  expect(loaded.size).toBe(8);
  expect(request).toHaveBeenCalledTimes(9);
});

test("local files can be prepared at sign-in on a device with no capture APIs", async () => {
  vi.stubGlobal("navigator", {locks:{request:lock}});
  vi.stubGlobal("MediaRecorder", undefined);
  const stop = prepareSpeech();
  await wait();
  expect(open).toHaveBeenCalledWith("transformers-cache");
  expect(request).toHaveBeenCalledTimes(8);
  expect(access).not.toHaveBeenCalled();
  stop?.();
});

test("an unsupported browser or unavailable storage leaves recording on its regular path", async () => {
  vi.stubGlobal("Worker", undefined);
  prepareSpeech();
  await wait();
  expect(open).not.toHaveBeenCalled();
  vi.stubGlobal("Worker", class {});
  open.mockRejectedValueOnce(new Error("storage unavailable"));
  prepareSpeech();
  await wait();
  expect(request).not.toHaveBeenCalled();
});

test("a cancelled recording stops waiting and leaving the dashboard aborts the download", async () => {
  const started = Promise.withResolvers<AbortSignal>();
  request.mockImplementationOnce(async (_url, init) => {
    const signal = init?.signal;
    if (!signal) throw new Error("missing signal");
    started.resolve(signal);
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true });
    });
  });
  const stop = prepareSpeech();
  const transfer = await started.promise;
  const note = new AbortController();
  const waiting = waitForSpeechPreparation(note.signal);
  note.abort();
  await expect(waiting).rejects.toThrow();
  expect(transfer.aborted).toBe(false);
  stop?.();
  expect(transfer.aborted).toBe(true);
  await wait();
  expect(cache.put).not.toHaveBeenCalled();
});
