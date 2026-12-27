import type { Signal } from "./adSignals";

// The model writes a review sentence using the vocabulary of the approved checks.
// Neither model prose nor instructions can introduce figures, causes, budget advice or links.
type Language = "en" | "ar";
type Parts = { why: string[]; check: string[] };
const phrases: Record<Signal["kind"], Record<Language, Parts>> = {
  expensive: {
    en: { why: ["The cost per conversation is above average.", "Conversations cost more here than across your paid campaigns."],
      check: ["Test a headline naming the exact model against the current headline.", "Test a model-specific opening question against the current greeting.", "Test showing the model and price together in the opening line."] },
    ar: { why: ["تكلفة المحادثة أعلى من المتوسط.", "تكلفة المحادثة هنا أعلى من متوسط حملاتكم المدفوعة."],
      check: ["جرّب عنوانًا يذكر طراز السيارة بالاسم وقارنه بالعنوان الحالي.", "جرّب سؤالًا عن الطراز المطلوب بدل التحية الحالية.", "جرّب ذكر الطراز والسعر معًا في أول سطر."] },
  },
  efficient: {
    en: { why: ["Conversations here cost less than average.", "This offer draws conversations at a lower cost."],
      check: ["Test offering two test drive times after answering the buyer’s question.", "Test ending the first helpful reply with a test drive invitation.", "Test asking buyers which day suits them for a test drive."] },
    ar: { why: ["تكلفة المحادثة أقل من المتوسط.", "هذا العرض يجذب استفسارات بتكلفة أقل."],
      check: ["جرّب عرض موعدين لتجربة القيادة بعد إجابة سؤال العميل.", "جرّب إنهاء أول رد مفيد بدعوة لتجربة القيادة.", "اسأل العميل عن اليوم الذي يناسبه لتجربة القيادة."] },
  },
  qualification: {
    en: { why: ["A smaller share of leads qualify here.", "This campaign trails the average qualification rate."],
      check: ["Offer two test drive times to interested buyers.", "Ask which day works for a test drive after answering the first question."] },
    ar: { why: ["نسبة العملاء المؤهلين أقل من المتوسط.", "تصل نسبة أقل من عملاء هذه الحملة إلى التأهيل."],
      check: ["اعرض على المهتمين موعدين لتجربة القيادة.", "اسأل عن يوم مناسب لتجربة القيادة بعد إجابة السؤال الأول."] },
  },
  qualifiedCost: {
    en: { why: ["Qualified leads cost more here.", "The cost per qualified lead is above average."],
      check: ["Test offering an itemized quote before arranging a visit.", "Ask whether the buyer wants a written quote including fees."] },
    ar: { why: ["تكلفة العميل المؤهل أعلى هنا.", "تكلفة تأهيل العميل تتجاوز المتوسط."],
      check: ["جرّب تقديم عرض سعر مفصّل قبل ترتيب الزيارة.", "اسأل العميل إن كان يرغب في عرض سعر مكتوب يشمل الرسوم."] },
  },
};

const phoneWords: Record<"efficient" | "expensive", Record<Language, Parts>> = {
  expensive: {
    en: { why: ["Calls lasting at least a minute cost more here than the call campaign average."],
      check: ["Test greeting callers with the advertised model and confirming availability.", "Test asking which model the caller saw before discussing the offer."] },
    ar: { why: ["تكلفة المكالمة التي استمرت دقيقة فأكثر أعلى من متوسط حملات الاتصال."],
      check: ["جرّب بدء المكالمة بذكر الطراز المُعلن وتأكيد توفره.", "جرّب سؤال المتصل عن الطراز الذي شاهده قبل شرح العرض."] },
  },
  efficient: {
    en: { why: ["Calls lasting at least a minute cost less here than the call campaign average."],
      check: ["Offer two test drive times after answering the caller’s question.", "Ask callers which day suits them for a test drive."] },
    ar: { why: ["تكلفة المكالمة التي استمرت دقيقة فأكثر أقل من متوسط حملات الاتصال."],
      check: ["اعرض موعدين لتجربة القيادة بعد الإجابة عن سؤال المتصل.", "اسأل المتصل عن اليوم المناسب لتجربة القيادة."] },
  },
};

function wordsFor({ kind, phone }: Signal) {
  return phone && (kind === "expensive" || kind === "efficient") ? phoneWords[kind] : phrases[kind];
}

export const writingInstructions = "Compose a short explanation in English and natural Arabic for each supplied comparison. Select the factual why and a safe fallback check. Write your own short review instruction in review, starting with the first word of a check and using only words from the checks for that language and signal, ending with a period. Tailor it to the sample size and magnitude. Avoid claims or budget advice. Keep the same intent in both languages. A conversation is not necessarily a lead. Explain the assigned experiment using only the supplied comparison. Consider the current setup when wording the check. For minuteCalls use only the Christian Brothers Automotive phone example from Invoca. They checked greetings and whether staff offer appointments. Test a model-specific greeting or a test drive offer as assigned. Call duration cannot prove qualification. For messaging, the model option tests a model-specific opener like Arabian Automobiles did for Nissan on WhatsApp. The appointment and quote options adapt Kia Italy’s WhatsApp handoff for test drives or quotes. Never assume current settings were used for the whole period. Treat these as hypotheses, never infer causation. No other text.";

function languageSchema({ why, check }: Parts) {
  return { type: "object", additionalProperties: false, required: ["why", "check", "review"],
    properties: { review: { type: "string" }, why: { type: "string", enum: why }, check: { type: "string", enum: check } } };
}

// The rule selects the test, the model explains it. A lower cost is never permission to scale.
function testFor(kind: Signal["kind"]): NonNullable<Signal["experiment"]> {
  if (kind === "expensive") return "model";
  return kind === "qualifiedCost" ? "quote" : "appointment";
}

export type Context = { delivery?: string; optimization?: string; impressions?: number; linkClicks?: number;
  minuteCalls?: number; placed?: number; connected20s?: number; conversations?: number; qualified?: number; leads?: number };
export function writingRequest(items: Signal[], evidence: Context[] = []) {
  const properties = Object.fromEntries(items.map((item) => [item.kind, {
    type: "object", additionalProperties: false, required: ["en", "ar", "experiment"],
    properties: { experiment: { type: "string", enum: [testFor(item.kind)] }, en: languageSchema(wordsFor(item).en), ar: languageSchema(wordsFor(item).ar) },
  }]));
  return {
    schema: { type: "object", properties, additionalProperties: false, required: Object.keys(properties) },
    user: JSON.stringify(items.map(({ kind, value, average, count }, index) => ({
      experiment: testFor(kind), evidence: evidence[index], kind, relativeToAverage: Math.round(100 * value / average) / 100,
      sample: count >= 10 ? "larger" : "small", vocabulary: wordsFor(items[index]),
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
    const en = sentence(property(pair, "en"), wordsFor(item).en);
    const ar = sentence(property(pair, "ar"), wordsFor(item).ar);
    if (!en || !ar) return null;
    const experiment = testFor(item.kind);
    if (property(pair, "experiment") !== experiment) return null;
    explained.push({ ...item, experiment, copy: { en, ar } });
  }
  return explained;
}
