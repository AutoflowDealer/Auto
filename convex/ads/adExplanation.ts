import type { Signal } from "./adSignals";

// The model writes a review sentence using the vocabulary of the approved checks.
// Neither model prose nor instructions can introduce figures, causes, budget advice or links.
type Language = "en" | "ar";
type Parts = { why: string[]; check: string[] };
const phrases: Record<Signal["kind"], Record<Language, Parts>> = {
  expensive: {
    en: { why: ["The cost per conversation is above average.", "Conversations cost more here than across your paid campaigns."],
      check: ["Check how clearly the ad describes the offer.", "Compare the offer with ads that start conversations for less.", "Check whether the price and terms are easy to find."] },
    ar: { why: ["تكلفة المحادثة أعلى من المتوسط.", "تكلفة المحادثة هنا أعلى من متوسط حملاتكم المدفوعة."],
      check: ["راجع وضوح العرض في الإعلان.", "قارن العرض بإعلانات تبدأ منها محادثات بتكلفة أقل.", "تأكد أن السعر والشروط واضحان."] },
  },
  efficient: {
    en: { why: ["Conversations here cost less than average.", "This offer draws conversations at a lower cost."],
      check: ["Check whether these inquiries lead to test drives.", "Compare buyer interest across your campaigns.", "Check whether the inquiries turn into qualified leads."] },
    ar: { why: ["تكلفة المحادثة أقل من المتوسط.", "هذا العرض يجذب استفسارات بتكلفة أقل."],
      check: ["راقب كم استفسارًا يصل إلى تجربة قيادة.", "قارن جدية المشترين بين حملاتكم.", "تحقق من تحوّل الاستفسارات إلى عملاء مؤهلين."] },
  },
  qualification: {
    en: { why: ["A smaller share of leads qualify here.", "This campaign trails the average qualification rate."],
      check: ["Check what buyers ask before a test drive.", "Compare the advertised terms with what buyers expect."] },
    ar: { why: ["نسبة العملاء المؤهلين أقل من المتوسط.", "تصل نسبة أقل من عملاء هذه الحملة إلى التأهيل."],
      check: ["راجع أسئلة المشترين قبل تجربة القيادة.", "قارن شروط العرض بتوقعات المشترين."] },
  },
  qualifiedCost: {
    en: { why: ["Qualified leads cost more here.", "The cost per qualified lead is above average."],
      check: ["Check where inquiries stop progressing.", "Compare the offer and the follow-up with stronger campaigns."] },
    ar: { why: ["تكلفة العميل المؤهل أعلى هنا.", "تكلفة تأهيل العميل تتجاوز المتوسط."],
      check: ["راجع المرحلة التي يتوقف عندها العملاء.", "قارن العرض والمتابعة بالحملات الأفضل في التأهيل."] },
  },
};

export const writingInstructions = "Compose a short explanation in English and natural Arabic for each supplied comparison. Select the factual why and a safe fallback check. Write your own short review instruction in review, starting with the first word of a check and using only words from the checks for that language and signal, ending with a period. Tailor it to the sample size and magnitude. Avoid claims or budget advice. Keep the same intent in both languages. A conversation is not necessarily a lead. Select one experiment per signal using the measured funnel and current setup. The model option tests a model-specific opener like Arabian Automobiles did for Nissan on WhatsApp. The appointment and quote options adapt Kia Italy’s WhatsApp handoff for test drives or quotes. Prefer model when clicks are not translating into conversations, appointment when qualification lags, quote when buyers need terms. Treat these as hypotheses, never infer causation. No other text.";

function languageSchema({ why, check }: Parts) {
  return { type: "object", additionalProperties: false, required: ["why", "check", "review"],
    properties: { review: { type: "string" }, why: { type: "string", enum: why }, check: { type: "string", enum: check } } };
}

export type Context = { delivery?: string; optimization?: string; impressions?: number; linkClicks?: number;
  conversations?: number; qualified?: number; leads?: number };
export function writingRequest(items: Signal[], evidence: Context[] = []) {
  const properties = Object.fromEntries(items.map(({ kind }) => [kind, {
    type: "object", additionalProperties: false, required: ["en", "ar", "experiment"],
    properties: { experiment: { type: "string", enum: ["model", "appointment", "quote"] }, en: languageSchema(phrases[kind].en), ar: languageSchema(phrases[kind].ar) },
  }]));
  return {
    schema: { type: "object", properties, additionalProperties: false, required: Object.keys(properties) },
    user: JSON.stringify(items.map(({ kind, value, average, count }, index) => ({
      evidence: evidence[index], kind, relativeToAverage: Math.round(100 * value / average) / 100,
      sample: count >= 10 ? "larger" : "small", vocabulary: phrases[kind],
    }))),
  };
}

function property(input: unknown, name: string): unknown {
  return input && typeof input === "object" ? (input as Record<string, unknown>)[name] : undefined;
}

function sentence(raw: unknown, allowed: Parts) {
  const why = property(raw, "why");
  const check = property(raw, "check");
  if (typeof why !== "string" || typeof check !== "string" || !allowed.why.includes(why) || !allowed.check.includes(check)) return null;
  const review = property(raw, "review");
  // No names, digits, links, currency, budget verbs or model-provided facts. If the model
  // leaves the rule's vocabulary, retain its approved fallback for that same rule.
  const safe = typeof review === "string" && validReview(review, allowed.check);
  return why + " " + (safe ? review : check);
}

function validReview(line: string, examples: string[]) {
  if (line.length > 110 || !line.endsWith(".")) return false;
  const words = line.slice(0, -1).split(" ");
  const bank = new Set(examples.flatMap(example => example.slice(0, -1).split(" ")));
  return words.length >= 5 && examples.some(example => example.startsWith(words[0] + " ")) &&
    words.every(word => bank.has(word));
}

export function explain(items: Signal[], text: string) {
  if (text.length > 8000) return null;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  const explained: Signal[] = [];
  for (const item of items) {
    const pair = property(raw, item.kind);
    const en = sentence(property(pair, "en"), phrases[item.kind].en);
    const ar = sentence(property(pair, "ar"), phrases[item.kind].ar);
    if (!en || !ar) return null;
    const experiment = property(pair, "experiment");
    if (experiment !== "model" && experiment !== "appointment" && experiment !== "quote") return null;
    explained.push({ ...item, experiment, copy: { en, ar } });
  }
  return explained;
}
