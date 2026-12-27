import { cancelsReview, stripCommandStops, words } from "@/lib/assistantLanguage";

/** Local-only recognition. Older engines may silently process speech on the
 * network so support for both the local flag and available() is mandatory. */
interface DeviceEngine {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
interface DeviceConstructor {
  new (): DeviceEngine;
  available?: (args: { langs: string[]; processLocally: true }) => Promise<string>;
}
export type Dictation = {
  start: () => void;
  stop: () => void;
  cancel: () => void;
};

export async function deviceRecognizer(lang: string): Promise<DeviceConstructor | null> {
  if (typeof window === "undefined") return null;
  const api = window as Window & {
    SpeechRecognition?: DeviceConstructor;
    webkitSpeechRecognition?: DeviceConstructor;
  };
  const C = api.SpeechRecognition ?? api.webkitSpeechRecognition;
  if (!C?.available || !("processLocally" in C.prototype)) return null;
  try {
    const state = await C.available({ langs: [lang], processLocally: true });
    return state === "available" ? C : null;
  } catch {
    return null;
  }
}
export function dictation(C: DeviceConstructor, lang: string, complete: (text: string) => void): Dictation {
  const engine = new C();
  let ended = false,
    started = false;
  let timer: number | undefined;
  const finish = (text: string, discard = false) => {
    if (ended) return;
    ended = true;
    window.clearTimeout(timer);
    engine.onresult = null;
    engine.onend = null;
    engine.onerror = null;
    try {
      engine.abort();
    } catch {
      /* already stopped */
    }
    if (!discard) complete(text);
  };
  engine.onresult = (e) => finish(e.results[0]?.[0]?.transcript?.trim() ?? "");
  engine.onend = () => finish("");
  engine.onerror = () => finish("");
  return {
    start() {
      if (ended || started) return;
      started = true;
      try {
        engine.lang = lang;
        engine.processLocally = true;
        if (engine.processLocally !== true) return finish("");
        engine.interimResults = false;
        engine.continuous = false;
        timer = window.setTimeout(() => finish(""), 60000);
        engine.start();
      } catch {
        finish("");
      }
    },
    stop() {
      if (ended) return;
      try {
        engine.stop();
      } catch {
        finish("");
      }
    },
    cancel() {
      finish("", true);
    },
  };
}

// Dictation may spell a list number or add a sentence stop. Normalize only
// command slots in the editable transcript, never arbitrary names or amounts.
const spokenNumbers = [
  ["one", "واحد", "واحدة"],
  ["two", "اثنين", "اثنان", "اتنين", "ثنين"],
  ["three", "ثلاث", "ثلاثة", "ثلاثه"],
  ["four", "اربع", "اربعة", "اربعه"],
  ["five", "خمس", "خمسة", "خمسه"],
  ["six", "ست", "ستة", "سته"],
  ["seven", "سبع", "سبعة", "سبعه"],
  ["eight", "ثمان", "ثمانية", "ثمانيه"],
];
// Only standalone reads from dealerReads may lose a dictation engine's final stop.
// Preserve punctuation in field values, confirmations, and free text.
const readPhrases = new Set([
  "collections summary", "how much did we collect today", "كم حصلنا اليوم", "ملخص التحصيل",
  "inventory value", "inventory report", "قيمة المخزون", "التزامات المخزون",
  "sales report this month", "sales this month", "مبيعات الشهر", "كم مبيعات الشهر",
  "expense report this month", "expenses this month", "مصاريف الشهر", "كم مصاريف الشهر",
  "lead conversion this month", "تحويل الفرص هذا الشهر",
  "my tasks", "tasks", "مهامي", "المهام", "customers", "العملاء", "الزباين",
  "available cars", "vehicles", "السيارات", "السيارات المتاحة", "my leads", "leads", "الفرص", "فرصي",
  "sales", "المبيعات", "expenses", "المصاريف", "المصروفات", "notifications", "اشعاراتي", "الاشعارات",
]);

export function appendDictation(draft: string, transcript: string, standalone: boolean) {
  const prefix = draft.trim();
  return [prefix, spokenCommand(transcript, standalone && !prefix)].filter(Boolean).join(" ");
}

export function spokenCommand(raw: string, standalone = false) {
  const text = raw.trim();
  if (cancelsReview(text)) return stripCommandStops(text);
  if (standalone && /[.؟?۔。!]$/u.test(text)) {
    const phrase = text.slice(0, -1).trimEnd();
    const read = words(phrase).replace(/^(?:show me |show |list |اعرض |ورجيني |فرجيني )/u, "");
    if (readPhrases.has(read)) return phrase;
  }
  if (
    /^(?:confirm all|اعتمد الكل|تأكيد الكل|اعتمد الجميع|confirm|cancel|اعتمد|إلغاء|الغاء|controls|screen|fields|chat|move|more|pages|help|الأزرار|الازرار|الشاشة|الصفحات|المزيد|مساعدة|محادثة|حرّك|حرك)\.$/iu.test(
      text,
    )
  )
    return text.slice(0, -1);
  const parts =
    /^(use|press|choose|اختر|اختار|اضغط|fill|set|عبّي|عبي|اكتب|complete task|cancel task|archive notification|mark read notification|أنجز مهمة|انجز مهمة|أرشف إشعار|ارشف اشعار)\s+(?:(?:number|رقم)\s+)?([\p{L}\d٠-٩]+)/iu.exec(
      text,
    );
  if (!parts) return text;
  const [, verb, word] = parts;
  const tail = text.slice(parts[0].length);
  if (/[\r\n\u2028\u2029]/u.test(tail)) return text;
  const field = /^(?:fill|set|عبّي|عبي|اكتب)$/iu.test(verb);
  if (field ? !/^(?:\s*=| with | to | بقيمة )/iu.test(tail) : !/^\.?$/u.test(tail)) return text;
  const number = word.toLowerCase().replace(/[أإآ]/gu, "ا");
  const index = spokenNumbers.findIndex((group) => group.includes(number));
  if (index < 0 && !/^[1-8١-٨]$/u.test(number)) return text;
  return verb + " " + (index < 0 ? number : index + 1) + (field ? tail : "");
}
