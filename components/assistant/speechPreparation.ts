import assets from "@/lib/assistantSpeechAssets.json";
import { browserCanRecordVoice } from "./voiceNote";

const root = "/assistant-asr-v1/";
let preparing: Promise<void> | undefined;

export function canReadAudioFile(): boolean {
  return typeof OfflineAudioContext === "function" && typeof Worker === "function";
}

export function canRecordLocally(): boolean {
  return canReadAudioFile() && browserCanRecordVoice();
}

// Match the versioned same-origin paths and Cache Storage used by our pinned
// Transformers.js worker. Only static model files are cached, never recordings.
async function populate(signal: AbortSignal) {
  const cache = await caches.open("transformers-cache");
  const files = [...Object.entries(assets.runtime),
    ...Object.entries(assets.files).map(([name, hash]) => [assets.model + "/" + name, hash] as const)];
  // Limit peak memory and avoid parallel large downloads on a fresh device.
  for (const [name, hash] of files) {
    signal.throwIfAborted();
    const path = root + name;
    if ((await cache.match(path))?.ok) continue;
    const bytes = hash.match(/../gu)?.map(pair => Number.parseInt(pair, 16)) ?? [];
    const response = await fetch(path, {
      signal, mode: "same-origin", redirect: "error",
      integrity: "sha256-" + btoa(String.fromCharCode(...bytes)),
    });
    if (!response.ok || signal.aborted) return;
    await cache.put(path, response);
  }
}

async function download(signal: AbortSignal) {
  if (navigator.locks) {
    await navigator.locks.request(root, { signal }, () => populate(signal));
  } else {
    await populate(signal);
  }
}

// Browsers may deny cache access, quota or locks. End the wait on any
// failure so recording can still use the worker's ordinary loading path.
function settleOrAbort(work: Promise<void>, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    function done() {
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
    void work.then(done, done);
    if (signal.aborted) done();
  });
}

/** The signed-in dashboard owns this transfer. It never asks for the microphone. */
export function prepareSpeech() {
  if (!canReadAudioFile()) return;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = window.setTimeout(stop, 600_000);
  const task = settleOrAbort(download(controller.signal), controller.signal);
  preparing = task;
  void task.then(() => {
    window.clearTimeout(timer);
    if (preparing === task) preparing = undefined;
  });
  return stop;
}

export async function waitForSpeechPreparation(signal: AbortSignal) {
  if (preparing) await settleOrAbort(preparing, signal);
  signal.throwIfAborted();
}
