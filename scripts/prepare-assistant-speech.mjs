// Mirror only fixed, digest-checked files. No runtime CDN dependency or third-party audio requests.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const output = join(process.cwd(), "public", "assistant-asr-v1");
const runtime = "https://unpkg.com/@huggingface/transformers@3.8.1";
const model = "https://huggingface.co/Xenova/whisper-base/resolve/64da57285918e20ea79ea5c88eed7197933abaa8";
const files = [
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
  {
    sha256: "d1d347fdb422e6347c2f843a90d375aa67ea3f4b3e20d2c3075f9a9f6243685b",
    name: "whisper-base/config.json",
    url: model + "/config.json",
  },
  {
    sha256: "3bba359e33fdd6dc1c10f71846a477d339b0242f462f70ea1dd73274caa38d05",
    name: "whisper-base/generation_config.json",
    url: model + "/generation_config.json",
  },
  {
    sha256: "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d",
    name: "whisper-base/preprocessor_config.json",
    url: model + "/preprocessor_config.json",
  },
  {
    sha256: "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce",
    name: "whisper-base/tokenizer_config.json",
    url: model + "/tokenizer_config.json",
  },
  {
    sha256: "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566",
    name: "whisper-base/tokenizer.json",
    url: model + "/tokenizer.json",
  },
  {
    sha256: "a6beb6baabb66f00b6a686d828c95ffca6146d51900cbad0266cad38f64cf861",
    name: "whisper-base/onnx/decoder_model_merged_quantized.onnx",
    url: model + "/onnx/decoder_model_merged_quantized.onnx",
  },
  {
    sha256: "3e345e977b55620a37c0c2b2af0644e019afdfad562dcf71eb929bb7274285f9",
    name: "whisper-base/onnx/encoder_model_quantized.onnx",
    url: model + "/onnx/encoder_model_quantized.onnx",
  },
];

function matches(bytes, digest) {
  return bytes && createHash("sha256").update(bytes).digest("hex") === digest;
}

async function prepare({ name, url, sha256: digest }) {
  const file = join(output, name);
  if (matches(await readFile(file).catch(() => null), digest)) return;
  await mkdir(dirname(file), { recursive: true });
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (!response.ok) throw Error("HTTP " + response.status);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!matches(bytes, digest)) throw Error("unexpected digest");
      await writeFile(file, bytes);
      return;
    } catch (error) {
      if (attempt === 3) throw new Error("Could not prepare " + name, { cause: error });
    }
  }
}

for (let i = 0; i < files.length; i += 3) await Promise.all(files.slice(i, i + 3).map(prepare));
