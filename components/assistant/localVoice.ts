import { waitForSpeechPreparation } from "./speechPreparation";

const sampleRate = 16_000;

export class UnsupportedChannels extends Error {}

function speechSamples(decoded: AudioBuffer): Float32Array {
  if (decoded.numberOfChannels === 1) return decoded.getChannelData(0);
  if (decoded.numberOfChannels !== 2) throw new UnsupportedChannels();
  // Web Audio §4 stereo-to-mono mix. Keep both sides of the conversation
  // at the same time positions and check the resulting signal for silence.
  const right = decoded.getChannelData(1);
  return decoded.getChannelData(0).map((left, i) => (left + right[i]) * 0.5);
}

/** Decode microphone audio locally. The worker only receives mono 16 kHz samples. */
export async function localTranscript(
  audio: ArrayBuffer,
  language: "ar" | "en",
  signal: AbortSignal,
  onReady: () => void,
): Promise<string> {
  const context = new OfflineAudioContext(1, 1, sampleRate);
  const decoded = await context.decodeAudioData(audio);
  signal.throwIfAborted();
  if (decoded.duration < 0.25 || decoded.duration > 65) throw new Error("No usable audio");
  const samples = speechSamples(decoded);
  if (!samples.some(value => Math.abs(value) > 0.005)) throw new Error("No usable audio");
  await waitForSpeechPreparation(signal);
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
            // The single-threaded fallback can take longer than two minutes.
            timer = window.setTimeout(fail, 360_000);
            return onReady();
          }
          if (data.kind === "result" && "text" in data && typeof data.text === "string" && data.text.trim()) {
            resolve(data.text.trim());
            return;
          }
        }
        fail();
      };
      // Keep the first syllable away from the edge of Whisper's analysis
      // window. Add silence only, without trimming or changing any samples.
      const mono = new Float32Array(samples.length + 2 * sampleRate);
      mono.set(samples, sampleRate);
      worker.postMessage({ language, samples: mono }, [mono.buffer]);
    });
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
    window.clearTimeout(timer);
    worker.terminate();
  }
}
