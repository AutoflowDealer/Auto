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
const wait = vi.fn<(ms: number) => Promise<void>>(async () => {});
const noJitter = () => 0;
const prepare = (files = [fixture], random = noJitter) =>
  prepareAssistantSpeech(output, files, { wait, random });
const status = (code: number, headers?: Record<string, string>) => new Response("", { status: code, headers });
const waits = () => wait.mock.calls.map(([ms]) => ms);
let output: string;

beforeEach(async () => {
  output = await mkdtemp(join(tmpdir(), "autoflow-speech-"));
  request.mockReset();
  wait.mockClear();
  vi.stubGlobal("fetch", request);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
    "whisper-large-v3-turbo/config.json",
    "whisper-large-v3-turbo/generation_config.json",
    "whisper-large-v3-turbo/onnx/decoder_model_merged_q4.onnx",
    "whisper-large-v3-turbo/onnx/encoder_model_q4.onnx",
    "whisper-large-v3-turbo/preprocessor_config.json",
    "whisper-large-v3-turbo/tokenizer.json",
    "whisper-large-v3-turbo/tokenizer_config.json",
  ]);
  for (const { name, sha256: digest, url } of speechFiles) {
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(new URL(url).protocol).toBe("https:");
    expect(name).toMatch(/^(?:whisper-large-v3-turbo\/(?:onnx\/)?)?[\w.-]+$/);
    if (name.startsWith("whisper-large-v3-turbo/")) {
      expect(url).toBe("https://huggingface.co/onnx-community/whisper-large-v3-turbo/resolve/20ccdf3fb3c2a33b7f66a4da0ce50b4b1c2db0c0/" + name.slice("whisper-large-v3-turbo/".length));
    }
  }
});

test("writes verified bytes in each batch and reuses them without a second download", async () => {
  request.mockImplementation(async () => new Response(contents));
  const files = Array.from({ length: 4 }, (_, i) => ({ ...fixture, name: "nested/model-" + i }));
  await prepare(files);
  for (const file of files) expect(await readFile(join(output, file.name))).toEqual(contents);
  await prepare(files);
  expect(request).toHaveBeenCalledTimes(4);
});

test("replaces a corrupt cache entry only after a successful, verified retry", async () => {
  await writeFile(join(output, fixture.name), "bad cache");
  request.mockResolvedValueOnce(status(503))
    .mockResolvedValueOnce(new Response("wrong digest"))
    .mockResolvedValueOnce(new Response(contents));
  await prepare();
  expect(request).toHaveBeenCalledTimes(3);
  expect(await readFile(join(output, fixture.name))).toEqual(contents);
});

test("waits longer after each 503 and then succeeds", async () => {
  request.mockResolvedValueOnce(status(503))
    .mockResolvedValueOnce(status(503))
    .mockResolvedValueOnce(new Response(contents));
  await prepare();
  expect(await readFile(join(output, fixture.name))).toEqual(contents);
  expect(waits()).toEqual([2000, 5000]);
});

test("adds up to a second of jitter to each wait", async () => {
  request.mockResolvedValueOnce(status(503)).mockResolvedValueOnce(new Response(contents));
  await prepare([fixture], () => 0.5);
  expect(waits()).toEqual([2500]);
});

test.each([408, 425, 429, 500, 502, 504])("tries again after HTTP %i", async (code) => {
  request.mockResolvedValueOnce(status(code)).mockResolvedValueOnce(new Response(contents));
  await prepare();
  expect(request).toHaveBeenCalledTimes(2);
});

test.each([
  ["a network error", new TypeError("fetch failed")],
  ["a timeout", new DOMException("The operation was aborted due to timeout", "TimeoutError")],
])("tries again after %s", async (_label, error) => {
  request.mockRejectedValueOnce(error).mockResolvedValueOnce(new Response(contents));
  await prepare();
  expect(request).toHaveBeenCalledTimes(2);
});

test.each([400, 401, 403, 404, 410])("fails at once on HTTP %i", async (code) => {
  request.mockImplementation(async () => status(code));
  await expect(prepare()).rejects.toThrow("Could not prepare voice.onnx: HTTP " + code + " (1 try)");
  expect(request).toHaveBeenCalledTimes(1);
  expect(waits()).toEqual([]);
});

test.each([
  ["seconds", "12", 12_000],
  ["an HTTP date", "Mon, 28 Dec 2026 12:00:09 GMT", 9000],
  ["more than the cap", "3600", 25_000],
  ["less than the planned wait", "0", 2000],
  ["unreadable", "soon", 2000],
])("respects Retry-After given as %s", async (_label, value, expected) => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-28T12:00:00Z"));
  request.mockResolvedValueOnce(status(429, { "Retry-After": value }))
    .mockResolvedValueOnce(new Response(contents));
  await prepare();
  expect(waits()).toEqual([expected]);
});

test("gives up after four tries and reports the file, last reason and count", async () => {
  request.mockImplementation(async () => status(503));
  await expect(prepare()).rejects.toMatchObject({
    message: "Could not prepare voice.onnx: HTTP 503 (4 tries)",
    cause: { message: "HTTP 503" },
  });
  expect(request).toHaveBeenCalledTimes(4);
  expect(waits()).toEqual([2000, 5000, 15_000]);
});

test("allows one more try after a wrong digest and never writes the bytes", async () => {
  request.mockImplementation(async () => new Response("wrong digest"));
  await expect(prepare()).rejects.toMatchObject({
    message: "Could not prepare voice.onnx: unexpected digest (2 tries)",
    cause: { message: "unexpected digest" },
  });
  expect(request).toHaveBeenCalledTimes(2);
  expect(await readdir(output)).toEqual([]);
});
