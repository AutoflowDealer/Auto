import type { NonPrepaidExpenseCategory } from "@autoflow/shared";
import { parseMajorToMinor } from "../../../lib/financeFeeTemplateForm";
import { parseDealNumberQuery } from "../../utils/dealNumberFormat";
import { supportedCurrencyScale } from "../../utils/money";
import { calendarDayNumber } from "./expenseProposal";
import { words } from "./assistantScope";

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

// Split only explicit separators and connectors followed by an operation.
// A failure to parse even one clause rejects the whole request.
export function clauses(input: string): string[] | null {
  const clean = words(input.replace(/\r?\n/gu, ";")).replace(/[.。]$/u, "");
  // words() collapses every run of whitespace to one space.
  const parts = clean.split(/(?:[;؛،]|,(?= )| then | ثم | (?:and |و ?)(?=(?:\d|قبض|استلم|صرف|دفعت|مصروف|معلومات|حالة |سجل |paid |spent |pending |unpaid |expense |receive|collect|deal info|show deal)))(?: ?(?:and |و(?=قبض|صرف|مصروف|دفعت|\d)|ثم ))?/u);
  if (parts.length === 1 && !info.test(clean) && !/^(?:قبض|استلمت|صرف|receive|received|collect|collected)\s/u.test(clean)) return null;
  return parts.map(s => s.trim().replace(/[.]$/u, ""));
}

export function parseItem(raw: string, currency: string, today: string): Item | null {
  const match = info.exec(raw);
  if (match) {
    const number = parseDealNumberQuery(match[1]);
    return number ? { type: "info", number } : null;
  }
  let line = raw;
  let date = today;
  const receipt = /^(?:سجل |اضف )?(?:receipt|received?|collected|collect|قبض|استلمت) /u.test(line);
  // Never strip a date out of a bank's name. A date following the
  // bank method is ambiguous, so require it before the method.
  const day = /(?:^| )(today|yesterday|اليوم|امس|مبارح|\d{4}-\d\d-\d\d)(?= |$)/u.exec(line);
  if (day && / (?:bank transfer|card|حوالة|حواله|بطاقة|بطاقه)(?: |$)/u.test(line.slice(0, day.index))) return null;
  // A date can be part of a receivable name. Accept a date for a receipt
  // only immediately after the verb, before the amount.
  if (receipt && day && !/^(?:سجل |اضف )?(?:receipt|received?|collected|collect|قبض|استلمت)$/u.test(line.slice(0, day.index))) return null;
  if (day) {
    line = line.replace(day[0], "").trim();
    if (/^\d/u.test(day[1])) date = day[1];
    else if (!["اليوم","today"].includes(day[1])) date = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  }
  if (calendarDayNumber(date) === null || date > today) return null;
  const pay = / (cash|نقدا|نقدي|كاش|bank transfer|card|حوالة|حواله|بطاقة|بطاقه)(?: ([\p{L}\d .-]{1,64}))?$/u.exec(line);
  const method = !pay ? null : /^(cash|نقدا|نقدي|كاش)$/u.test(pay[1]) ? "CASH" :
    /^(card|بطاقة|بطاقه)$/u.test(pay[1]) ? "CARD" : "BANK_TRANSFER";
  const bank = pay?.[2]?.trim();
  if ((method === "CASH" && bank) || (method && method !== "CASH" && !bank)) return null;
  if (pay) line = line.slice(0, pay.index);
  const prefix = /^(?:سجل |اضف )?(paid|spent|صرف|صرفت|دفعت|دفعنا|receipt|received?|collected|collect|قبض|استلمت|pending expense|unpaid expense|مصروف معلق|مصروف غير مدفوع|expense|مصروف) /u.exec(line);
  if (prefix) line = line.slice(prefix[0].length);
  const verb = prefix?.[1] ?? "";
  const incoming = /^(receipt|received?|collected|collect|قبض|استلمت)$/u.test(verb);
  if (!method && (incoming || /^(paid|spent|صرف|صرفت|دفعت|دفعنا)$/u.test(verb))) return null;
  if (method && /pending|unpaid|معلق|غير مدفوع/u.test(verb)) return null;
  const values = /^(\d{1,9}(?:[.٫]\d{1,3})?) (?:((?!for )[a-z]{3}|دينار|دنانير) )?(?:(for|from|على|عن|من) )?(.+)$/u.exec(line);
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
  if (incoming) {
    // Require a single explicit title delimiter. "From Home" is a possible
    // debt name, so never infer a shorter target from "receive 12 From Home".
    if (values[3] !== "for" && values[3] !== "على") return null;
    if (!/^[\p{L}\d .-]{1,80}$/u.test(title)) return null;
    return { type: "receipt", title, amount, date, method, bank, category: null, categoryAr: "تحصيل ذمة" };
  }
  const category = descriptions.get(title);
  return category ? { type: method ? "paid" : "pending", amount, title, date, category: category.category, categoryAr: category.categoryAr, method, bank } : null;
}
