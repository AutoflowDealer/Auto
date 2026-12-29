import type { NonPrepaidExpenseCategory } from "@autoflow/shared";
import { parseMajorToMinor } from "../../../lib/financeFeeTemplateForm";
import { parseDealNumberQuery } from "../../utils/dealNumberFormat";
import { supportedCurrencyScale } from "../../utils/money";
import { calendarDayNumber } from "./expenseProposal";
import { assistantIntent, permitsBareAmount, saleEvidence, salesInstruction, unsafeNumbers, words } from "./assistantScope";

// Each synonym group represents one bill description. Keep water and
// electricity distinct even though both are utilities.
const categories: Array<[NonPrepaidExpenseCategory, string, string[]]> = [
  ["TRANSPORT", "نقل", ["fuel|petrol|gasoline|بنزين", "diesel|ديزل", "parking|مواقف|اصطفاف", "transport|نقل|مواصلات"]],
  ["MAINTENANCE", "صيانة", ["maintenance|صيانة|صيانه", "spare parts|قطع غيار"]],
  ["REPAIR", "تصليح", ["repair|repairs|تصليح"]],
  ["DETAILING", "تنظيف", ["cleaning|detailing|تنظيف|غسيل"]],
  ["RENT", "إيجار", ["rent|ايجار", "office rent|ايجار المكتب", "showroom rent|ايجار المعرض"]],
  ["MARKETING", "تسويق", ["marketing|advertising|تسويق|اعلان|اعلانات"]],
  ["OFFICE", "مكتب", ["office supplies|قرطاسية|قرطاسيه"]],
  ["UTILITIES", "خدمات", ["electricity|كهرباء|كهربا", "internet|انترنت", "water|ماء", "phone bill|هاتف"]],
  ["FEES", "رسوم", ["fees|رسوم", "registration|تسجيل", "licensing|ترخيص"]],
  ["SALARIES", "رواتب", ["salaries|رواتب"]],
];
const descriptions = new Map<string, {category: NonPrepaidExpenseCategory; categoryAr: string; key: string}>();
for (const [category, categoryAr, groups] of categories) {
  for (const group of groups) {
    const aliases = group.split("|");
    for (const name of aliases) descriptions.set(name, {category, categoryAr, key:aliases[0]});
  }
}
export function billDescription(title: string) {
  return descriptions.get(title)?.key ?? title;
}
export type Item =
  | { type: "info"; number: number }
  | { type: "receipt" | "paid" | "pending"; title: string; amount: number; date: string;
      category: NonPrepaidExpenseCategory | null; categoryAr: string; method: "CASH" | "BANK_TRANSFER" | "CARD" | null; bank?: string };
const info = /^(?:show deal|deal info|deal status|status of deal|معلومات (?:عن |بخصوص )?(?:ال)?صفق[ةه]|حالة (?:ال)?صفق[ةه]|اعرض (?:ال)?صفق[ةه]) (?:رقم )?((?:(?:d-?|#) ?)?\d{1,15})[؟?]?$/u;

// Route every explicit payment and receipt through the same review and
// replay lookup, even when a request contains just one operation.
const movement = /^(?:سجل |اضف )?(?:(paid|spent|صرف|صرفت|دفعت|دفعنا)|(receipt|received?|collect(?:ed)?|قبض|استلمت)) /u;
const unpaid = /^(?:سجل |اضف )?(?:pending expense|unpaid expense|مصروف معلق|مصروف غير مدفوع) /u;

// Only a whole token immediately after an explicit expense verb. No searching
// for numbers in descriptions, bank names, dates or receivable titles.
const spokenAmounts = new Map<string, number>([
  ["one", 1], ["واحد", 1], ["two", 2], ["اثنين", 2], ["ثنين", 2],
  // Keep the standard ة ending. A ه ending can instead mean a fraction
  // of an earlier amount (عُشْرَهُ → عشره) once words() strips the vowels.
  ["three", 3], ["ثلاثة", 3], ["four", 4], ["اربعة", 4],
  ["five", 5], ["خمسة", 5], ["six", 6], ["ستة", 6],
  ["seven", 7], ["سبعة", 7], ["eight", 8], ["ثمانية", 8],
  ["nine", 9], ["تسعة", 9], ["ten", 10], ["عشرة", 10],
  ["eleven", 11], ["twelve", 12], ["thirteen", 13], ["fourteen", 14], ["fifteen", 15],
  ["sixteen", 16], ["seventeen", 17], ["eighteen", 18], ["nineteen", 19],
  // Arabic tens can coincide with dual fractions after normalization
  // (عُشْرَيْن → عشرين). Require digits before matching a prior receipt.
  ["twenty", 20], ["thirty", 30], ["forty", 40], ["fifty", 50],
  ["sixty", 60], ["seventy", 70], ["eighty", 80], ["ninety", 90],
]);
// words() removes vowel marks. عُشر دينار is a fraction, never ten dinars.
const beforePluralDinars = new Map([["ثلاث", 3], ["اربع", 4], ["خمس", 5], ["ست", 6], ["سبع", 7], ["ثمان", 8], ["تسع", 9], ["عشر", 10]]);

function explicitExpensePrefix(part: string) {
  const action = movement.exec(part);
  return action?.[1] ? action[0] : unpaid.exec(part)?.[0];
}

export function allowedInSpokenList(part: string, item: Item): boolean {
  // No word conversion for deal numbers or receipts. Permit the existing
  // numeric forms only where the target cannot absorb a second operation.
  if (item.type === "info") return true;
  if (item.type === "receipt") return item.method === "CASH" && /^\p{L}+(?: \d+)?$/u.test(item.title);
  // parseItem already requires an explicit method for every paid row and
  // an unpaid marker for pending ones. A numeric sibling needs no verb.
  return item.type === "pending" || (item.type === "paid" && item.method === "CASH");
}

export function spokenExpense(part: string): string {
  const prefix = explicitExpensePrefix(part);
  if (!prefix) return part;
  const rest = part.slice(prefix.length);
  const [word, currency] = rest.split(" ", 2);
  const amount = spokenAmounts.get(word) ?? (currency === "دنانير" ? beforePluralDinars.get(word) : undefined);
  return amount === undefined ? part : prefix + amount + rest.slice(word.length);
}

const dayPattern = /(?:^| )(today|yesterday|اليوم|امس|مبارح|\d{4}-\d\d-\d\d)(?= |$)/u;
const paymentPattern = / (cash|نقدا|نقدي|كاش|bank transfer|card|حوالة|حواله|بطاقة|بطاقه)(?: ([\p{L}\d .-]{1,64}))?$/u;

// A bank or a receivable may itself be called "From Home". Check the
// expense clause before identity lookup, without consuming those names.
function unclearDirection(part: string) {
  if (movement.exec(part)?.[2]) return false;
  const expense = part.replace(dayPattern, "").trim().replace(paymentPattern, "");
  return /(?:^| )(?:from|من)(?= |$)/u.test(expense);
}

function ambiguousQuantity(part: string): boolean {
  if (movement.exec(part)?.[2]) return false;
  const line = part.replace(dayPattern, "").replace(paymentPattern, "").trim();
  const prefix = explicitExpensePrefix(line) ?? /^(?:سجل |اضف )?(?:expense|مصروف) /u.exec(line)?.[0] ?? "";
  const [number, ...rest] = line.slice(prefix.length).split(" ");
  if (!spokenAmounts.has(number) && !beforePluralDinars.has(number) && !/^\d+(?:[.٫]\d+)?$/u.test(number)) return false;
  const title = rest.join(" ");
  // The uncountable “parking” and the countable “مواقف” share a category.
  // Keep the spoken title until after this check.
  return descriptions.has(title) && !permitsBareAmount(title);
}

export function failed(ar: boolean, count: number, index?: number): { kind: "blocked"; text: string } {
  const head = index === undefined
    ? (ar ? "تعذّر التحقق من القائمة. راجع التفاصيل والصلاحيات." : "Check the list, details and permissions.")
    : (ar ? "راجع البند " + index + " والمبلغ والتاريخ وطريقة الدفع والتصنيف." :
      "Check item " + index + ", amount, date, payment method and category.");
  return { kind: "blocked", text: head + "\n" + (ar ? "لم يُحفظ أي بند." : "No items saved.") +
    (count > 0 && count <= 10 ? "\n" + Array.from({length: count}, (_, i) => (i+1) + (ar ? " · لم يُنفذ" : " · Not executed")).join("\n") : "") };
}

// The same check applies before issuing a new review, returning an old
// review or following a retry pointer. A completed receipt has no writer.
export function inspectBatch(message: string, ar: boolean) {
  const parts = clauses(message);
  if (!parts) return null;
  if (!parts.length || parts.length > 10 || /[\u202a-\u202e\u2066-\u2069]/u.test(message)) {
    return { parts: [], problem: failed(ar, parts.length) };
  }
  // An account may itself end in a period. Ask before any canonical
  // comparison, including recovery of a payment under a different spelling.
  const stop = parts.findIndex(part => /[.。]$/u.test(part));
  if (stop !== -1) {
    const reply = failed(ar, parts.length, stop + 1);
    const prompt = ar ? "احذف نقطة نهاية الجملة. إذا كانت النقطة جزءًا من اسم الحساب فاختره من النموذج."
      : "Remove the sentence stop. If it belongs to the account name, select the account in the form.";
    return { parts: [], problem: { ...reply, text: prompt + "\n" + reply.text } };
  }
  const index = parts.findIndex(unclearDirection);
  if (index !== -1) {
    const reply = failed(ar, parts.length, index + 1);
    const prompt = ar ? "هل تقصد قبضًا أم صرفًا؟ حدّد الذمة للقبض أو اكتب «دفعت» للمصروف."
      : "Receipt or expense? Name the receivable for a receipt or use “paid” for an expense.";
    return { parts, problem: { ...reply, text: prompt + "\n" + reply.text } };
  }
  return { parts, problem: quantityFailure(parts, ar) ?? missingPayment(parts, ar) };
}

// This also runs on stored reviews. A previous item cannot supply a
// payment status for the next one. Counted headings are already expanded.
function missingPayment(parts: readonly string[], ar: boolean) {
  const index = parts.findIndex(part =>
    !movement.test(part) && !unpaid.test(part) && !info.test(part) && !paymentPattern.test(part) &&
    /^(?:(?:سجل |اضف )?(?:expense|مصروف) )?\d/u.test(part.replace(dayPattern, "").trim()));
  if (index < 0) return null;
  const problem = failed(ar, parts.length, index + 1);
  const prompt = ar ? "حدّد طريقة الدفع أو اكتب «مصروف معلق» لكل بند غير مدفوع."
    : "Specify a payment method or say “pending expense” for each unpaid item.";
  return { ...problem, text: prompt + "\n" + problem.text };
}

function quantityFailure(parts: readonly string[], ar: boolean) {
  const unclear = parts.findIndex(ambiguousQuantity);
  if (unclear !== -1) {
    const reply = failed(ar, parts.length, unclear + 1);
    const clarify = ar ? "هل هذا عدد أم مبلغ؟ اكتب المبلغ مع العملة." : "Is that a count or an amount? Include the currency with the amount.";
    return { ...reply, text: clarify + "\n" + reply.text };
  }
  return null;
}

// A vehicle label or a person's name cannot introduce another instruction.
// Strip a joined Arabic conjunction for this check only, never for matching.
export function containsOperation(label: string, allowTerms = false) {
  if (!allowTerms && saleEvidence(label).monetary) return true;
  // A recognizer can attach a digit directly to a verb (ودفع٥).
  return label.split(/[^\p{L}]+/u).some(token => {
    const verb = token.replace(/^و(?=\p{Script=Arabic})/u, "").replace(/^(?:[بفل]?ال|لل)/u, "");
    return movement.test(verb + " ") ||
      /^(?:صرفنا|قبضت|قبضنا|استلمنا|تحصيل|مصروف|مصاريف|معلومات|حالة|اعرض|سجل|اضف|افتح|اعمل|انشئ|ثم|expense|expenses|unpaid|pending|show|deal|quote|add|create|open|then|and)$/u.test(verb) ||
      /^(?:ادفع|اصرف|اقبض|حول|دفع(?:تين|وا)?|فاتور[ةه]|بيعنا|بعنا|بيع|شراء|صفق[ةه]|عرض|sold|sell|sale|buy|invoice|refund|transfer|pay)$/u.test(verb);
  });
}

// null leaves ordinary commands on their existing path. false refuses a
// mixed or incomplete narrative. Only the deposit field supplies money.
// Keep each name whole for prepare() to resolve under the current permissions.
export function financingNarrative(input: string) {
  const sale = salesInstruction(input);
  if (!sale) return null;
  const termsSpoken = saleEvidence(input);
  if (termsSpoken.cash && termsSpoken.financed) return false;
  const body = sale.body.replace(/[.]$/u, "");
  const start = /^جديد[ةه] لل(?:عميل|زبون) (?:اسمه )?/u.exec(body);
  if (sale.intent !== "deal" || !start || !/تمويل/u.test(body) || !/شرك[ةه] /u.test(body) || !/دفع[ةه] /u.test(body)) {
    // Ordinary quotes and deals consume their own complete field stream.
    return containsOperation(body, true) ? false : null;
  }
  const rest = body.slice(start[0].length).replace(/[،,] ?/gu, ", ");
  const customer = /^(\p{L}+(?: \p{L}+){1,4}?),? (?:الصفق[ةه] )?(?:على |مع )?شرك[ةه] /u.exec(rest);
  if (!customer) return false;
  const lender = /^(\p{L}+(?: \p{L}+){0,4}) لل?تمويل,? /u.exec(rest.slice(customer[0].length));
  if (!lender) return false;
  const last = rest.slice(customer[0].length + lender[0].length);
  const terms = /^و?دفع[ةه] (?:اولى |ل)(الفين|\d{1,9}) دينار,? (?:السيار[ةه]|المركب[ةه]) ([\p{L}\d-]+(?: [\p{L}\d-]+){0,5})$/u.exec(last);
  if (!terms || assistantIntent(input) !== "deal") return false;
  const [, amount, vehicle] = terms;
  // A model can legitimately contain a word beginning with و. Check the
  // actual token, not just the initial letter. Replacing a label resets money.
  if ([customer[1], lender[1], vehicle].some(name => name.length > 100 || containsOperation(name))) return false;
  return { mode: "FINANCED" as const, customer: customer[1], company: lender[1], vehicle,
    deposit: amount === "الفين" ? 2000 : Number(amount) };
}

// Give the canonical parser and receipt lookup priority over amount-only
// dictation help whenever an item actually names a method or payment state.
export function hasPaymentInstruction(message: string): boolean {
  const parts = clauses(message) ?? [words(message).replace(/[.。]$/u, "")];
  return parts.some(part => movement.test(part) || unpaid.test(part) ||
    paymentPattern.test(part.replace(dayPattern, "").trim()));
}

// A shared "pending" heading is safe only when the stated count matches
// every item, each with its own dinar amount and known description. Expand
// into ordinary clauses so replay, currency, permissions and writes stay shared.
function countedExpenses(clean: string): string[] | null {
  const header = /^(?:(?:i['’]d like to |i want to |please )?(?:record |add |log )?(\S+) pending expenses|(?:بدي |اريد )?(?:اسجل |سجل |اضف )?(مصروفين معلقين|(\S+) مصاريف معلق[ةه]))(?= |[:,،;؛]|$)/u.exec(clean);
  if (!header) return null;
  const count = header[1] ?? header[3];
  const expected = count === undefined ? 2
    : spokenAmounts.get(count) ?? beforePluralDinars.get(count) ?? (/^(?:[2-9]|10)$/u.test(count) ? Number(count) : 0);
  if (!Number.isInteger(expected) || expected < 2 || expected > 10) return [];
  const body = clean.slice(header[0].length).trim().replace(/^[:,،;؛] ?/u, "");
  // The first و in واحد is part of the number, not a conjunction.
  const entries = body.split(/(?:[,،;؛] ?(?:and |و(?!احد ) ?)?| and | و(?!احد ) ?)/u);
  if (entries.length !== expected) return [];
  const parts: string[] = [];
  for (const entry of entries) {
    const match = /^(\p{L}+|\d{1,9}(?:[.٫]\d{1,3})?) (dinars?|jod|دينار|دنانير) (?:for |على |عن )?(.+)$/u.exec(entry.trim());
    if (!match || !descriptions.has(match[3])) return [];
    const currency = match[2] === "دنانير" ? "دنانير" : "jod";
    parts.push("pending expense " + match[1] + " " + currency + " " + match[3]);
  }
  return parts;
}

// Split only explicit separators and connectors followed by an operation.
// A failure to parse even one clause rejects the whole request.
export function clauses(input: string): string[] | null {
  if (unsafeNumbers(input)) return [];
  // "deal info" and "deal status" start an information item in a list.
  const narrative = /^deal (?:info|status) /u.test(words(input)) ? null : financingNarrative(input);
  if (narrative !== null) return narrative ? null : [];
  const literal = words(input.replace(/\r?\n/gu, ";"));
  const clean = literal.replace(/[.。]$/u, "");
  // words() collapses every run of whitespace to one space.
  const counted = countedExpenses(clean);
  const parts = counted ?? literal.split(/(?:[;؛،]|,(?= )| then | ثم | (?:and |و ?)(?=(?:\d|قبض|استلم|صرف|دفعت|مصروف|معلومات|حالة |سجل |paid |spent |pending |unpaid |expense |receive|collect|deal info|show deal)))(?: ?(?:and |و(?=قبض|صرف|مصروف|دفعت|\d)|ثم ))?/u);
  const numericPayment = /^\d/u.test(clean) && paymentPattern.test(clean.replace(dayPattern, "").trim());
  if (parts.length === 1 && !numericPayment && !info.test(clean) && !movement.test(clean) && !ambiguousQuantity(clean)) return null;
  const result = parts.map(s => {
    const text = s.trim();
    const stem = text.replace(/[.。]$/u, "").trimEnd();
    return paymentPattern.exec(stem)?.[2] ? text : stem;
  });
  // Check original short forms before either caller compares canonical text.
  // A marked fraction (عُشْر) must never become an integer, even with دنانير.
  // [] rejects the entire list. null would fall through to single intents.
  const marked = input.normalize("NFKC").split(/[\s:،,;؛]+/u).some(token =>
    /[\u064b-\u065f]/u.test(token) && beforePluralDinars.has(words(token).replace(/^و/u, "")));
  if (marked && (counted || result.some(part => spokenExpense(part) !== part))) return [];
  return result;
}

export function parseItem(raw: string, currency: string, today: string): Item | null {
  if (unclearDirection(raw)) return null;
  const match = info.exec(raw);
  if (match) {
    const number = parseDealNumberQuery(match[1]);
    return number ? { type: "info", number } : null;
  }
  let line = raw;
  let date = today;
  const initial = movement.exec(line);
  // Never strip a date out of a bank's name. A date following the
  // bank method is ambiguous, so require it before the method.
  const day = dayPattern.exec(line);
  if (day && / (?:bank transfer|card|حوالة|حواله|بطاقة|بطاقه)(?: |$)/u.test(line.slice(0, day.index))) return null;
  // A date can be part of a receivable name. Accept a date for a receipt
  // only immediately after the verb, before the amount.
  if (initial?.[2] && day && day.index !== initial[0].length - 1) return null;
  if (day) {
    line = line.replace(day[0], "").trim();
    if (/^\d/u.test(day[1])) date = day[1];
    else if (!["اليوم","today"].includes(day[1])) date = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  }
  if (calendarDayNumber(date) === null || date > today) return null;
  const pay = paymentPattern.exec(line);
  const method = !pay ? null : /^(cash|نقدا|نقدي|كاش)$/u.test(pay[1]) ? "CASH" :
    /^(card|بطاقة|بطاقه)$/u.test(pay[1]) ? "CARD" : "BANK_TRANSFER";
  const bank = pay?.[2]?.trim();
  if ((method === "CASH" && bank) || (method && method !== "CASH" && !bank)) return null;
  if (pay) line = line.slice(0, pay.index);
  const action = movement.exec(line);
  const prefix = action ?? /^(?:سجل |اضف )?(pending expense|unpaid expense|مصروف معلق|مصروف غير مدفوع|expense|مصروف) /u.exec(line);
  if (prefix) line = line.slice(prefix[0].length);
  if (action && !method) return null;
  if (!method && !unpaid.test(raw)) return null;
  if (method && /pending|unpaid|معلق|غير مدفوع/u.test(prefix?.[0] ?? "")) return null;
  const values = /^(\d{1,9}(?:[.٫]\d{1,3})?) (?:((?!for )[a-z]{3}|دينار|دنانير) )?(?:(for|على|عن) )?(.+)$/u.exec(line);
  // Currency is consumed only when explicitly supported. "for" is a preposition.
  if (!values) return null;
  const named = values[2];
  if (named && (/دينار|دنانير/u.test(named) ? "JOD" : named.toUpperCase()) !== currency) return null;
  const scale = supportedCurrencyScale(currency);
  if (scale === null) return null;
  const minor = parseMajorToMinor(values[1], scale);
  if (!minor.ok || minor.minor <= 0) return null;
  const amount = minor.minor / 10 ** scale;
  const title = values[4].trim();
  if (action?.[2]) {
    // Require a single explicit title delimiter. "From Home" is a possible
    // debt name, so never infer a shorter target from "receive 12 From Home".
    if (values[3] !== "for" && values[3] !== "على") return null;
    if (!/^[\p{L}\d .-]{1,80}$/u.test(title)) return null;
    return { type: "receipt", title, amount, date, method, bank, category: null, categoryAr: "تحصيل ذمة" };
  }
  const category = descriptions.get(title);
  return category ? { type: method ? "paid" : "pending", amount, title, date, category: category.category, categoryAr: category.categoryAr, method, bank } : null;
}
