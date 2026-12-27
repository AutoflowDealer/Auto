/** Decode microphone audio locally. The worker only receives mono 16 kHz samples. */
export async function localTranscript(
  audio: ArrayBuffer,
  language: "ar" | "en",
  signal: AbortSignal,
  onReady: () => void,
): Promise<string> {
  const context = new OfflineAudioContext(1, 1, 16000);
  const decoded = await context.decodeAudioData(audio);
  signal.throwIfAborted();
  const samples = decoded.getChannelData(0);
  if (decoded.duration < 0.25 || decoded.duration > 65 || !samples.some(value => Math.abs(value) > 0.005)) {
    throw new Error("No usable audio");
  }
  const worker = new Worker("/assistant-speech.js", { type: "module" });
  let timer: number | undefined;
  let abort: (() => void) | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new Error("Speech unavailable"));
      abort = fail;
      signal.addEventListener("abort", fail, { once: true });
      // Allow for the initial model download. Once loaded, bound just the transcription.
      timer = window.setTimeout(fail, 300_000);
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (data && typeof data === "object" && "kind" in data) {
          if (data.kind === "ready") {
            window.clearTimeout(timer);
            timer = window.setTimeout(fail, 120_000);
            return onReady();
          }
          if (data.kind === "result" && "text" in data && typeof data.text === "string" && data.text.trim()) {
            resolve(data.text.trim());
            return;
          }
        }
        fail();
      };
      const mono = samples.slice();
      worker.postMessage({ language, samples: mono }, [mono.buffer]);
    });
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
    window.clearTimeout(timer);
    worker.terminate();
  }
}
