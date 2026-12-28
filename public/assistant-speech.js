// Same-origin module worker. No recording or transcript is stored or uploaded.
import { env, pipeline } from "./assistant-asr-v1/transformers.min.js";

const base = new URL("./assistant-asr-v1/", self.location.href).href;
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = base;
env.backends.onnx.wasm.wasmPaths = base;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

self.onmessage = async ({ data }) => {
  try {
    if (!(data.samples instanceof Float32Array) || !["ar", "en"].includes(data.language)) throw new Error("Invalid recording input");
    const recognize = await pipeline("automatic-speech-recognition", "whisper-small", {
      dtype: "q8",
      device: "wasm",
    });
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
