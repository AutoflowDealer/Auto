// @vitest-environment node
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { prepareAssistantSpeech, speechFiles } from "./prepare-assistant-speech.mjs";

const contents = Buffer.from("model fixture");
const sha256 = createHash("sha256").update(contents).digest("hex");
const fixture = { name: "voice.onnx", url: "https://example.test/voice", sha256 };
const request = vi.fn<typeof fetch>();
let output: string;

beforeEach(async () => {
  output = await mkdtemp(join(tmpdir(), "autoflow-speech-"));
  request.mockReset();
  vi.stubGlobal("fetch", request);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  if (dirname(output) === tmpdir() && output.startsWith(join(tmpdir(), "autoflow-speech-"))) {
    await rm(output, { recursive: true, force: true });
  }
});

test("every runtime, model and license has a unique destination and a pinned digest", () => {
  const names = speechFiles.map((file) => file.name);
  expect(names.sort()).toEqual([
    "onnxruntime-LICENSE.txt",
    "ort-wasm-simd-threaded.jsep.mjs",
    "ort-wasm-simd-threaded.jsep.wasm",
    "transformers-LICENSE.txt",
    "transformers.min.js",
    "whisper-LICENSE.txt",
    "whisper-small/config.json",
    "whisper-small/generation_config.json",
    "whisper-small/onnx/decoder_model_merged_quantized.onnx",
    "whisper-small/onnx/encoder_model_quantized.onnx",
    "whisper-small/preprocessor_config.json",
    "whisper-small/tokenizer.json",
    "whisper-small/tokenizer_config.json",
  ]);
  for (const { name, sha256: digest, url } of speechFiles) {
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(new URL(url).protocol).toBe("https:");
    expect(name).toMatch(/^(?:whisper-small\/(?:onnx\/)?)?[\w.-]+$/);
    if (name.startsWith("whisper-small/")) {
      expect(url).toBe("https://huggingface.co/Xenova/whisper-small/resolve/2d67713f236afa48a18992566e7647f6ca848e13/" + name.slice("whisper-small/".length));
    }
  }
});

test("writes verified bytes in each batch and reuses them without a second download", async () => {
  request.mockImplementation(async () => new Response(contents));
  const files = Array.from({ length: 4 }, (_, i) => ({ ...fixture, name: "nested/model-" + i }));
  await prepareAssistantSpeech(output, files);
  for (const file of files) expect(await readFile(join(output, file.name))).toEqual(contents);
  await prepareAssistantSpeech(output, files);
  expect(request).toHaveBeenCalledTimes(4);
});

test("replaces a corrupt cache entry only after a successful, verified retry", async () => {
  await writeFile(join(output, fixture.name), "bad cache");
  request.mockResolvedValueOnce(new Response("", { status: 503 }))
    .mockResolvedValueOnce(new Response("wrong digest"))
    .mockResolvedValueOnce(new Response(contents));
  await prepareAssistantSpeech(output, [fixture]);
  expect(request).toHaveBeenCalledTimes(3);
  expect(await readFile(join(output, fixture.name))).toEqual(contents);
});

test("rejects persistent digest mismatches without writing unverified bytes", async () => {
  request.mockImplementation(async () => new Response("wrong digest"));
  await expect(prepareAssistantSpeech(output, [fixture])).rejects.toMatchObject({
    message: "Could not prepare voice.onnx",
    cause: { message: "unexpected digest" },
  });
  expect(request).toHaveBeenCalledTimes(3);
  expect(await readdir(output)).toEqual([]);
});
