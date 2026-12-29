// Same-origin module worker. No recording or transcript is stored or uploaded.
import { env, pipeline } from "./assistant-asr-v1/transformers.min.js";

const base = new URL("./assistant-asr-v1/", self.location.href).href;
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = base;
env.backends.onnx.wasm.wasmPaths = base;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

async function loadPreparedRuntime() {
  try {
    const cache = await caches.open("transformers-cache");
    const wasm = await cache.match(base + "ort-wasm-simd-threaded.jsep.wasm");
    if (wasm?.ok) env.backends.onnx.wasm.wasmBinary = await wasm.arrayBuffer();
  } catch {
    // Storage is optional. The same-origin runtime path works without it.
  }
}

// Prefer an actual GPU when it is available. Neither path sends audio to a
// service. Both use the same model files and language selected for this clip.
async function loadRecognizer() {
  const task = "automatic-speech-recognition";
  const model = "whisper-large-v3-turbo";
  try {
    const adapter = await self.navigator.gpu?.requestAdapter();
    if (adapter && !adapter.info?.isFallbackAdapter) {
      return await pipeline(task, model, { dtype: "q4", device: "webgpu" });
    }
  } catch {
    // The browser can expose WebGPU but deny its use or reject an operator.
  }
  return pipeline(task, model, { dtype: "q4", device: "wasm" });
}

self.onmessage = async ({ data }) => {
  try {
    if (!(data.samples instanceof Float32Array) || !["ar", "en"].includes(data.language)) throw new Error("Invalid recording input");
    await loadPreparedRuntime();
    const recognize = await loadRecognizer();
    self.postMessage({ kind: "ready" });
    const result = await recognize(data.samples, {
      language: data.language,
      task: "transcribe",
      chunk_length_s: 30,
      stride_length_s: 5,
      do_sample: false,
    });
    self.postMessage({ kind: "result", text: result.text });
  } catch {
    self.postMessage({ kind: "error" });
  }
};
