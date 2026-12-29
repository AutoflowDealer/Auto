// Mirror only fixed, digest-checked files. No runtime CDN dependency or third-party audio requests.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const runtime = "https://unpkg.com/@huggingface/transformers@3.8.1";
const model = "https://huggingface.co/Xenova/whisper-small/resolve/2d67713f236afa48a18992566e7647f6ca848e13";
function modelFile(sha256, path) {
  return { sha256, name: "whisper-small/" + path, url: model + "/" + path };
}

export const speechFiles = [
  {
    sha256: "aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa",
    name: "transformers.min.js",
    url: runtime + "/dist/transformers.min.js",
  },
  {
    sha256: "08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9",
    name: "ort-wasm-simd-threaded.jsep.mjs",
    url: runtime + "/dist/ort-wasm-simd-threaded.jsep.mjs",
  },
  {
    sha256: "c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39",
    name: "ort-wasm-simd-threaded.jsep.wasm",
    url: runtime + "/dist/ort-wasm-simd-threaded.jsep.wasm",
  },
  {
    sha256: "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
    name: "transformers-LICENSE.txt",
    url: runtime + "/LICENSE",
  },
  {
    sha256: "b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d",
    name: "whisper-LICENSE.txt",
    url: "https://raw.githubusercontent.com/openai/whisper/v20250625/LICENSE",
  },
  {
    sha256: "2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c",
    name: "onnxruntime-LICENSE.txt",
    url: "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.22.0/LICENSE",
  },
  modelFile("5a6429d21d7a3379dd0861b74510f9f7076f32b563bffc9fcb072482d55ab3be", "config.json"),
  modelFile("0b7407a4e53a677f826e03c75d409e6f830663932bf43dda3b08c5efa2223279", "generation_config.json"),
  modelFile("a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d", "preprocessor_config.json"),
  modelFile("2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce", "tokenizer_config.json"),
  modelFile("27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566", "tokenizer.json"),
  modelFile("fcfc6100dc7339e7507e10f8b274350be7c4f8d8b575f0293f94cc0e156d6d24", "onnx/decoder_model_merged_quantized.onnx"),
  modelFile("969f5ac12974340386bf7a02ea6626003e5e2dee396ffc6ab0eec282bf55ba06", "onnx/encoder_model_quantized.onnx"),
];

function matches(bytes, digest) {
  return bytes && createHash("sha256").update(bytes).digest("hex") === digest;
}

// One try more than there are waits. With the cap and jitter a file waits 78 s at most.
const retryDelaysMs = [2000, 5000, 15_000];
const retryAfterCapMs = 25_000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Retry-After is either a number of seconds or an HTTP date.
function retryAfterMs(value) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return ms > 0 ? Math.min(ms, retryAfterCapMs) : 0;
}

async function download(url, digest) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(90_000) });
    if (!response.ok) {
      const { status } = response;
      return {
        error: new Error("HTTP " + status),
        // Any other status, such as 404, will not change by asking again.
        retry: status >= 500 || [408, 425, 429].includes(status),
        retryAfter: retryAfterMs(response.headers.get("retry-after")),
      };
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!matches(bytes, digest)) return { error: new Error("unexpected digest"), retry: true, wrongDigest: true };
    return { bytes };
  } catch (error) {
    return { error, retry: true };
  }
}

async function prepare(output, { name, url, sha256: digest }, { wait, random }) {
  const file = join(output, name);
  if (matches(await readFile(file).catch(() => null), digest)) return;
  await mkdir(dirname(file), { recursive: true });
  let wrongDigests = 0;
  for (let tries = 1; ; tries++) {
    const { bytes, error, retry, retryAfter = 0, wrongDigest } = await download(url, digest);
    if (bytes) return writeFile(file, bytes);
    if (wrongDigest) wrongDigests++;
    // A wrong digest can be a cut download, so it gets one more try and no more.
    if (!retry || wrongDigests > 1 || tries > retryDelaysMs.length) {
      const reason = [error.message, error.cause?.code].filter(Boolean).join(" ");
      const count = tries === 1 ? "1 try" : tries + " tries";
      throw new Error("Could not prepare " + name + ": " + reason + " (" + count + ")", { cause: error });
    }
    await wait(Math.max(retryDelaysMs[tries - 1], retryAfter) + Math.round(random() * 1000));
  }
}

export async function prepareAssistantSpeech(
  output = join(process.cwd(), "public", "assistant-asr-v1"),
  files = speechFiles,
  { wait = sleep, random = Math.random } = {},
) {
  for (let i = 0; i < files.length; i += 3) {
    await Promise.all(files.slice(i, i + 3).map((file) => prepare(output, file, { wait, random })));
  }
}
