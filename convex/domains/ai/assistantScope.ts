import type { Doc } from "../../_generated/dataModel";

export function activeEmployee(membership:Doc<"memberships">,role:Doc<"roles">,user:Doc<"users">){
  return !membership.impersonationGrantId&&!membership.offboardingStatus&&!role.isDeleted&&role.orgId===membership.orgId&&
    role._id===membership.roleId&&user._id===membership.userId&&!user.disabled&&user.clerkDeletedAt===undefined;
}
import { words } from "../../../lib/assistantLanguage";
export { words, cancelsReview } from "../../../lib/assistantLanguage";
const unrelated =
  /[<>{}\p{Cc}\u200b-\u200f\u202a-\u202e]|https?:|(?:^|[^\p{L}])(?:describe|history of|اخبرني|compose|sonnet|limerick|constellations|planets|اعطيني|عطيني|solve|plus|minus|calculate|name the|math|planets|احسب|احسبلي|حل|who|why|what|which|when|where|whose|how|wherever|generate|answer|roleplay|chat|president|football|world cup|politics|lyrics|capital of|مين|من هو|ما هو|شو|ايش|كيف|ليش|وين|متى|مبارا[ةه]|بالمبارا[ةه]|فاز|تحدث|ناقش|ignore|system|prompt|instructions?|assistant|chatgpt|claude|code|python|write|explain|translate|tell|joke|poem|story|essay|recipe|weather|pretend|summari[sz]e|disregard|تجاهل|انس[ىا]|التعليمات|اكتب|احكيلي|اشرح|ترجم|الطقس|طقس|الجو|نكت[ةه]|قصيد[ةه]|شعر|وصف[ةه]|برمج[ةه]|كود|سؤال|جاوب|لخص)(?:[^\p{L}]|$)/u;
export function listedAction(input: string) {
  const command = words(input);
  const task = /^(complete|cancel|انجز|الغ|الغي) (?:task|مهم[ةه]|المهم[ةه]) ([1-6])$/u.exec(command);
  if (task)
    return {
      type: "task" as const,
      index: Number(task[2]) - 1,
      status: /^(complete|انجز)$/u.test(task[1]) ? ("COMPLETED" as const) : ("CANCELLED" as const),
    };
  const move = /^(?:reschedule task|اجل المهم[ةه]|اجل مهم[ةه]) ([1-6]) (?:to|الى) (\d{4}-\d{2}-\d{2})$/u.exec(command);
  if (move) return { type: "task" as const, index: Number(move[1]) - 1, date: move[2] };
  const note = /^(archive|mark read|ارشف|قرات) (?:notification|اشعار|الاشعار) ([1-6])$/u.exec(command);
  if (note)
    return { type: "notification" as const, index: Number(note[2]) - 1, archive: /^(archive|ارشف)$/u.test(note[1]) };
}
// Each numeric span, including its punctuation, must come from the same
// source characters. The only supported digit conversion is ٠-٩ to 0-9.
// Only call words on this closed alphabet when building the raw signature.
function numberSpans(input: string) {
  const spans = input.match(/[0-9٠-٩.,،٬٫%٪:+/=#-]+/gu) ?? [];
  return spans.filter(span => /[0-9٠-٩]/u.test(span)).map(words).join(" ");
}

export function unsafeNumbers(input: string) {
  const rest = input.replace(/[0-9٠-٩]/gu, "");
  if (/\p{N}/u.test(rest) || /[0-9٠-٩]/u.test(rest.normalize("NFKC"))) return true;
  if (!/[0-9٠-٩]/u.test(input)) return false;
  // U+FE77 expands into tatweel and fatha, both stripped by words().
  // Comparing whole spans also catches marks after decimal separators
  // and lookalikes that normalization would turn into dots or commas.
  return /[0-9٠-٩][\u0640\u064b-\u065f]/u.test(input.normalize("NFKC")) ||
    numberSpans(input) !== numberSpans(words(input));
}

// Discovery may broaden a collision set. Only a unique, literal result
// may be selected. Do not first discard names with unsupported notation:
// that can silently redirect a request to a sibling.
export function directoryKey(label: string) {
  return words(label).replace(/[\p{P}\p{S}\p{C}\s]+/gu, " ").trim();
}
export function literalTarget(label: string) {
  return unsafeNumbers(label) || /[\p{C}\p{Zl}\p{Zp}]/u.test(label) ? undefined : words(label);
}
export function notationHelp(ar: boolean) {
  return {kind:"blocked" as const, text:ar
    ? "اكتب المبالغ بأرقام عادية مثل ١٢ أو 12. لم يُحفظ أي بند."
    : "Use plain digits such as 12 or ١٢ for amounts. No items saved."};
}

// Admission, assignee and entity slots, and confirmation must agree on
// which words denote a mode or a financial field.
export function saleMode(token: string) {
  if (/^(?:cash|كاش|نقدي|نقدا|نقد)$/u.test(token)) return "CASH";
  if (/^(?:finance|financed|financing|instal{1,2}ments?|تمويل|تقسيط|اقساط)$/u.test(token)) return "FINANCED";
}
export function saleEvidence(input: string) {
  const tokens = words(input).split(/[^\p{L}%٪]+/u).map(token =>
    token.replace(/^و(?=\p{Script=Arabic})/u, "").replace(/^(?:[بفل]?ال|لل)/u, ""));
  const cash = tokens.some(token => saleMode(token) === "CASH");
  const financed = tokens.some(token => saleMode(token) === "FINANCED" ||
    /^(?:approval|approved|deposit|down|payment|months?|percent|دفع[ةه]|موافق[ةه]|شهر|اشهر|بالمية|نسب[ةه]|[%٪])$/u.test(token));
  const monetary = cash || financed || tokens.some(token =>
    /^(?:price|jod|dinars?|ب?سعر|خصم|مبلغ|دينار|دنانير)$/u.test(token));
  return {cash, financed, monetary};
}

// Admission and extraction must consume exactly the same leading verb.
// Otherwise adding "open" can put a second deal's price back in scope.
const salesOpeners = [
  ["deal", /^(?:(?:(?:create|prepare|new|save|add|start|open) (?:a )?)?(?:(cash|financed) )?deal|sold|بيعنا|بعنا|(?:افتح |ابدأ |ابدا |جهز |اعمل |سجل |اضف |انشئ )?صفق[ةه])\s+(?=\S)/u],
  ["quote", /^(?:(?:(?:create|prepare|new|save|add) (?:a )?)?(?:(cash|financed) )?quote|(?:جهز |اعمل |سجل |اضف |انشئ )?عرض سعر)\s+(?=\S)/u],
] as const;
export function salesInstruction(input: string) {
  const command = words(input).replace(/^(?:please |لو سمحت |بدي |ممكن )/u, "");
  for (const [intent, pattern] of salesOpeners) {
    const match = pattern.exec(command);
    if (match) return { intent, mode: match[1], body: command.slice(match[0].length) };
  }
  return null;
}

export function assistantIntent(message: string) {
  if (unsafeNumbers(message)) return null;
  const text = words(message);
  if (!text || text.length > 1000 || unrelated.test(text) || /[?؟]/u.test(text)) return null;
  const listed = listedAction(text);
  if (listed) return listed.type === "task" ? "manageTask" : "manageNotification";
  const command = text.replace(/^(?:please |لو سمحت |بدي |ممكن )/u, "");
  const amount =
    /\d|(?:^| )(?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|hundred|thousand|واحد|اثنين|ثلاث[ةه]?|اربع[ةه]?|ست[ةه]?|سبع[ةه]?|ثماني[ةه]?|تسع[ةه]?|عشر[ةه]|خمس[ةه]|عشرين|ثلاثين|خمسين|مي[ةه]|مائ[ةه]|الف)(?: |$)/u.test(
      command,
    );
  if (
    amount &&
    (/^(?:paid|spent|expense|record (?:an? )?expense|pending expense|unpaid expense|دفعت|دفعنا|صرفت|صرفنا|مصروف|سجل مصروف|اضف مصروف|فاتور[ةه])\s+\S/u.test(
      command,
    ) ||
      /^\d+(?:[.,]\d+)?\s+(?:jod|دينار|لير[ةه]|بنزين|fuel|rent|parking)(?:\s|$)/u.test(command) ||
      /^(?:fuel|rent|parking|office rent|بنزين|ايجار|كهرباء|مصاريف|صيانة)\s+/u.test(command))
  )
    return "expense";
  if (
    /^(?:(?:add|create|new|register) (?:a )?customer|(?:اضف|سجل|ضيف|انشئ) (?:عميل(?! محتمل)|زبون)|عميل جديد|زبون جديد)\s+\S/u.test(
      command,
    )
  )
    return "customer";
  if (
    /^(?:(?:add|create|new|register) (?:a )?lead|(?:اضف|سجل|ضيف|انشئ) (?:فرص[ةه]|عميل محتمل)|فرص[ةه] جديد[ةه])\s+\S/u.test(
      command,
    )
  )
    return "lead";
  if (
    /^(?:(?:add|create|new|assign) (?:a )?task|remind me|(?:اضف|سجل|ضيف|انشئ) مهم[ةه]|ذكرني|مهم[ةه])\s+\S/u.test(
      command,
    )
  )
    return "task";
  return salesInstruction(text)?.intent ?? null;
}
export type AssistantIntent = NonNullable<ReturnType<typeof assistantIntent>>;
/** Only the closed, bilingual expense grammar is eligible for remote extraction.
 * Unknown tokens anywhere, including an extra clause, stop before key access.
 * Local free-text fields never use this path. */
const bill =
  /^(?:(?:paid|spent|expense|record an expense|pending expense|unpaid expense|دفعت|دفعنا|صرفت|صرفنا|مصروف(?: معلق| غير مدفوع)?|سجل مصروف|اضف مصروف|فاتور[ةه]) )?(\d{1,9}(?:\.\d{1,3})?)(?: (jod|dinars?|دينار|دنانير|لير[ةه]))? (for |على |ل)?(fuel|petrol|gasoline|parking|(?:office |showroom )?rent|electricity|water|advertising|marketing|cleaning|transport|maintenance|repairs?|spare parts|insurance|registration|licensing|detailing|internet|phone bill|office supplies|salaries|fees|utilities|بنزين|ديزل|موقف|مواقف|اصطفاف|ايجار(?: المكتب| المعرض)?|كهرباء|كهربا|ماء|مي|اعلان|اعلانات|تسويق|تنظيف|مواصلات|نقل|صيان[ةه]|تصليح|قطع غيار|تامين|تسجيل|ترخيص|غسيل|انترنت|هاتف|قرطاسي[ةه]|رواتب|رسوم)(?: (?:today|yesterday|tomorrow|اليوم|امس|مبارح|اول امبارح|\d{4}-\d{2}-\d{2}))?(?:[،,]? (?:cash|card|cheque|bank transfer|نقدا|كاش|بطاق[ةه]|شيك|حوال[ةه]))?\.?$/u;

// A currency or price preposition disambiguates "3 for salaries". Without
// one, accept only non-countable bills in both list and single-item intake.
export function permitsBareAmount(title: string): boolean {
  return /^(?:fuel|petrol|gasoline|diesel|parking|transport|maintenance|cleaning|detailing|(?:office |showroom )?rent|electricity|internet|water|licensing|بنزين|ديزل|اصطفاف|نقل|مواصلات|صيان[ةه]|تنظيف|غسيل|ايجار(?: المكتب| المعرض)?|كهرباء|كهربا|انترنت|ماء|مي|ترخيص)$/u.test(title);
}
export function billAmount(message: string): number | null {
  if (message.length > 200 || /[\p{C}]/u.test(message)) return null;
  const match = bill.exec(words(message));
  if (!match || (!match[2] && !match[3] && !permitsBareAmount(match[4]))) return null;
  return Number(match[1]) > 0 && assistantIntent(message) === "expense" ? Number(match[1]) : null;
}
export function permitsPaidExtraction(message: string): boolean {
  return billAmount(message) !== null;
}

/** Refuse ambiguous symbols and denominations that differ from the shop.
 * An amount followed by an unknown three-letter code is not a price. */
export function currencyMatches(input: string, currency: string) {
  const value = words(input);
  if (/[\p{Sc}]|(?:ليره|ليرة|ريال|جنيه|درهم|شيكل|فلس|ليرات)/u.test(value)) return false;
  for (const match of value.matchAll(/(?:^|[^\p{L}])(usd|jod|eur|gbp|sar|aed|kwd|bhd|omr|qar|egp|dollars?|euros?|dinars?|دينار|دنانير|دولار|يورو|د\.ا)(?=$|[^\p{L}])/gu)) {
    const name = match[1];
    const code = /^(dinars?|دينار|دنانير|د\.ا)$/u.test(name) ? "JOD" :
      /^(dollars?|دولار)$/u.test(name) ? "USD" : /^(euros?|يورو)$/u.test(name) ? "EUR" : name.toUpperCase();
    if (code !== currency) return false;
  }
  for (const token of value.matchAll(/\d\s*([a-z]{3})\b/gu)) {
    if (!["for","and","car","via","gas"].includes(token[1]) && token[1].toUpperCase() !== currency) return false;
  }
  return true;
}
