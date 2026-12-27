// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createHttpTranscriber } from "./voiceTranscriptHttpAdapter";
import {
  ALLOWED_VOICE_MIME_TYPES,
  MAX_TRANSCRIPT_CHARS,
  MAX_VOICE_NOTE_BYTES,
  checkVoiceNote,
} from "./voiceTranscriptLimits";

const URL_SECRET = "https://stt.internal.example/v1/transcribe?k=SENTINEL_URL";
const TOKEN_SECRET = "SENTINEL_TOKEN_123";
const audio = (bytes: number): ArrayBuffer => new Uint8Array(bytes).fill(3).buffer;

interface Call {
  url: string;
  method: string | undefined;
  headers: Headers;
  body: unknown;
}

let calls: Call[] = [];
let logged: string[] = [];

function stubFetch(answer: (init: RequestInit) => Promise<Response>): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const request = init ?? {};
      calls.push({ url: String(input), method: request.method, headers: new Headers(request.headers), body: request.body });
      return await answer(request);
    })
  );
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  calls = [];
  logged = [];
  const capture = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "info").mockImplementation(capture);
  vi.spyOn(console, "warn").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
  vi.spyOn(console, "debug").mockImplementation(capture);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the http transcriber", () => {
  test("a 200 with text returns the trimmed text; the request carries the raw bytes and type", async () => {
    stubFetch(async () => json({ text: "  paid 35 for fuel \n" }));
    const result = await createHttpTranscriber({ url: URL_SECRET })({ audio: audio(10), mimeType: "audio/webm" });
    expect(result).toEqual({ ok: true, text: "paid 35 for fuel" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(URL_SECRET);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.headers.get("content-type")).toBe("audio/webm");
    expect((calls[0]?.body as ArrayBuffer).byteLength).toBe(10);
  });

  test("whitespace-only text is no_speech", async () => {
    stubFetch(async () => json({ text: " \n\t " }));
    expect(await createHttpTranscriber({ url: URL_SECRET })({ audio: audio(10), mimeType: "audio/webm" })).toEqual({
      ok: false,
      reason: "no_speech",
    });
  });

  test("text over 4000 characters is cut to 4000, not to 1000", async () => {
    stubFetch(async () => json({ text: "a".repeat(MAX_TRANSCRIPT_CHARS + 500) }));
    const result = await createHttpTranscriber({ url: URL_SECRET })({ audio: audio(10), mimeType: "audio/webm" });
    expect(result).toEqual({ ok: true, text: "a".repeat(4000) });
  });

  test.each([
    ["a 500", async () => json({ text: "x" }, 500)],
    ["a 204", async () => new Response(null, { status: 204 })],
    ["malformed JSON", async () => new Response("not json", { status: 200 })],
    ["JSON without text", async () => json({ transcript: "x" })],
    ["a non-string text", async () => json({ text: 42 })],
    [
      "a network error",
      async (): Promise<Response> => {
        throw new TypeError("connect ECONNREFUSED SENTINEL_URL");
      },
    ],
  ])("%s is transcriber_error", async (_label, answer) => {
    stubFetch(answer);
    expect(await createHttpTranscriber({ url: URL_SECRET, token: TOKEN_SECRET })({ audio: audio(10), mimeType: "audio/webm" })).toEqual({
      ok: false,
      reason: "transcriber_error",
    });
  });

  test("an abort at the 30 second limit is timeout", async () => {
    vi.useFakeTimers();
    stubFetch(
      (init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        })
    );
    const pending = createHttpTranscriber({ url: URL_SECRET })({ audio: audio(10), mimeType: "audio/webm" });
    await vi.advanceTimersByTimeAsync(29_999);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: false, reason: "timeout" });
  });

  test("the Authorization header is sent only when a token is set", async () => {
    stubFetch(async () => json({ text: "hi" }));
    await createHttpTranscriber({ url: URL_SECRET })({ audio: audio(10), mimeType: "audio/webm" });
    await createHttpTranscriber({ url: URL_SECRET, token: TOKEN_SECRET })({ audio: audio(10), mimeType: "audio/webm" });
    expect(calls[0]?.headers.get("authorization")).toBeNull();
    expect(calls[1]?.headers.get("authorization")).toBe(`Bearer ${TOKEN_SECRET}`);
  });

  test("failures log a fixed label and the status; never the url, token, text or audio", async () => {
    stubFetch(async () => json({ text: "SENTINEL_TRANSCRIPT" }, 502));
    await createHttpTranscriber({ url: URL_SECRET, token: TOKEN_SECRET })({ audio: audio(10), mimeType: "audio/webm" });
    stubFetch(async () => {
      throw new TypeError(`failed ${URL_SECRET} ${TOKEN_SECRET}`);
    });
    await createHttpTranscriber({ url: URL_SECRET, token: TOKEN_SECRET })({ audio: audio(10), mimeType: "audio/webm" });
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.some((line) => line.includes("502"))).toBe(true);
    const everything = logged.join("\n");
    for (const secret of ["SENTINEL_URL", "SENTINEL_TOKEN", "SENTINEL_TRANSCRIPT", "stt.internal.example"]) {
      expect(everything).not.toContain(secret);
    }
  });
});

describe("the voice note limits", () => {
  test("the allow-list is exactly what the browsers record", () => {
    expect([...ALLOWED_VOICE_MIME_TYPES].sort()).toEqual(
      ["audio/mp4", "audio/mp4;codecs=mp4a.40.2", "audio/ogg", "audio/ogg;codecs=opus", "audio/webm", "audio/webm;codecs=opus"].sort()
    );
    expect(MAX_VOICE_NOTE_BYTES).toBe(1_000_000);
  });

  test.each([
    ["audio/webm", 1],
    ["  Audio/WebM;codecs=opus ", 1_000_000],
    ["audio/mp4;codecs=mp4a.40.2", 500],
  ])("%s with %i bytes is accepted", (mimeType, bytes) => {
    expect(checkVoiceNote(bytes, mimeType)).toEqual({ ok: true });
  });

  test.each([
    ["audio/webm", 0],
    ["audio/webm", 1_000_001],
    ["video/webm", 10],
    ["audio/wav", 10],
    ["", 10],
    ["audio/webm;codecs=vp9", 10],
  ])("%s with %i bytes is refused", (mimeType, bytes) => {
    expect(checkVoiceNote(bytes, mimeType)).toEqual({ ok: false });
  });
});
