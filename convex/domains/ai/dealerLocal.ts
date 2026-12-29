import type { MutationCtx } from "../../_generated/server";
import type { Id } from "../../_generated/dataModel";
import type { Fields } from "./dealerFields";
import { words, type AssistantIntent } from "./assistantScope";
import { dealershipToday } from "./expenseProposalRequest";

// Free text remains inside AutoFlow. Only exact fields go on to normal record
// resolution. Ambiguity belongs in a follow-up, never in a guessed write.
function afterCommand(input: string, pattern: RegExp) {
  const parts = input.trim().split(/\s+/u);
  const prefix = pattern.exec(words(input))?.[0]?.trim();
  return prefix ? parts.slice(prefix.split(" ").length).join(" ") : "";
}
const start = /^(?:please |لو سمحت |بدي |ممكن )/u;
const person = /^[\p{L}\p{M}][\p{L}\p{M}'’-]*(?: [\p{L}\p{M}][\p{L}\p{M}'’-]*){0,4}$/u;
function contact(input: string): Fields | null {
  const value = afterCommand(
    input,
    /^(?:(?:add|create|new|register) (?:a )?customer|(?:اضف|سجل|ضيف|انشئ) (?:عميل|زبون)|عميل جديد|زبون جديد) /u,
  );
  const phone = /(?:^| )(?:(?:phone|mobile|رقم|هاتف) )?(\+?[\d٠-٩][\d٠-٩ -]{6,19})$/iu.exec(value);
  const name = value.slice(0, phone?.index ?? value.length).trim();
  if (!person.test(name)) return null;
  const [firstName, ...family] = name.split(" ");
  return { firstName, lastName: family.join(" ") || null, phone: phone?.[1] };
}
function lead(input: string): Fields | null {
  const value = afterCommand(
    input,
    /^(?:(?:add|create|new|register) (?:a )?lead|(?:اضف|سجل|ضيف|انشئ) (?:فرص[ةه]|عميل محتمل)|فرص[ةه] جديد[ةه]) /u,
  );
  const [name, source] = value.split(/ (?:from|via|من|عن طريق) /iu, 2);
  const customer = name.replace(/^ل(?=[\u0621-\u064a])/u, "");
  if (!person.test(customer) && !/^\+?[\d -]{7,20}$/.test(words(customer))) return null;
  return { customer, source };
}
async function task(ctx: MutationCtx, orgId: Id<"organizations">, input: string): Promise<Fields | null> {
  let title = afterCommand(
    input,
    /^(?:(?:add|create|new|assign) (?:a )?task|remind me(?: to)?|(?:اضف|سجل|ضيف|انشئ) مهم[ةه]|ذكرني|مهم[ةه]) /u,
  );
  // Dictation commonly places the day before the action. Preserve the
  // original title spelling, and never silently choose between two days.
  const leading = /^(today|tomorrow|اليوم|بكرا|بكره|بكرة|غدا) (?:to )?(.+)$/iu.exec(title);
  if (leading) title = leading[2];
  const assignment = /(?:^| )(?:(?:assigned to|assign to|للموظف|للموظفة) )([\p{L}\p{M} '-]+)$/iu.exec(title);
  if (assignment) title = title.slice(0, assignment.index).trim();
  const trailing = /(?:^| )(?:(?:on|due|بتاريخ) )?(today|tomorrow|اليوم|بكرا|بكره|بكرة|غدا)$/iu.exec(title)
    ?? /(?:^| )(?:(?:on|due|بتاريخ) )?([\d٠-٩]{4}-[\d٠-٩]{2}-[\d٠-٩]{2})$/iu.exec(title);
  if (leading && trailing) return null;
  const when = leading ?? trailing;
  let date: string | undefined;
  if (when) {
    const term = words(when[1]);
    if (trailing) title = title.slice(0, trailing.index).trim();
    const today = await dealershipToday(ctx, orgId, Date.now());
    date = /^\d/.test(term)
      ? term
      : /^(today|اليوم)$/u.test(term)
        ? today
        : new Date(Date.parse(today + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  }
  if (!title || title.length > 100 || (/^(?:assign task|assign a task) /u.test(words(input)) && !assignment))
    return null;
  return { title, date, employee: assignment?.[1] };
}
function normalizedNumbers(message: string) {
  const input = words(message);
  // Dictation can join the preposition to the amount. Only remove it inside
  // a new deal's financing → payment in dinars → vehicle sequence. Keep the
  // ordinary amount, ambiguity and review checks for the resulting field.
  const fields = /^صفق[ةه] جديد[ةه] لل(?:عميل|زبون) /u.test(input)
    ? input.replace(/(تمويل[,،]? و?دفع[ةه] )ل(?=(?:الفين|\d{1,9}) دينار[,،]? (?:السيار[ةه]|المركب[ةه]) )/gu, "$1")
    : input;
  return fields
    .replace(/(?<![\d,٬])\d{1,3}(?:[,٬]\d{3})+(?![\d,٬])/gu, (v) => v.replace(/[,٬]/gu, ""))
    .replace(/(?<=\d)[,٬،](?=\d)/gu, "~")
    .replace(/٫/gu, ".")
    .replace(/الفين/gu, "2000")
    .replace(/(?<![\d.~])(\d+)\s*(?:الف|thousand)(?=\s|$)/gu, (_, n: string) => String(Number(n) * 1000));
}
function amount(text: string, pattern: RegExp) {
  const matches = Array.from(text.matchAll(pattern));
  if (matches.length !== 1) return;
  const match = matches[0];
  const suffix = text.slice(match.index + match[0].length);
  const before = text.slice(0, match.index);
  if (
    /[\d.~]$/u.test(before) ||
    !/^\s/u.test(suffix) ||
    /^\s+(?!\d+(?:\.\d+)?\s*(?:%|٪|months?|شهر|اشهر))(?:\d|ونص|وربع|نصف|الف|thousand|million|مليون|and a half)/u.test(
      suffix,
    )
  )
    return;
  const n = Number(match[1]);
  return Number.isSafeInteger(Math.round(n * 1000)) && /^\d+(?:\.\d{1,3})?$/.test(match[1]) ? n : undefined;
}
// Select only a unique phrase actually spoken. The review layer subsequently
// checks the matching row, scope and availability again on every revision.
function mention(sentence: string, labels: string[]): string | undefined {
  const found = new Set<string>();
  for (const label of labels) {
    const term = words(label);
    if (!term || term.length > 100) continue;
    if (
      sentence.includes(" " + term + " ") ||
      sentence.includes(" ل" + term + " ") ||
      sentence.includes(" ال" + term + " ")
    )
      found.add(term);
  }
  const all = [...found];
  const longest = all.filter(
    (term) => !all.some((other) => term !== other && (" " + other + " ").includes(" " + term + " ")),
  );
  return longest.length === 1 ? longest[0] : undefined;
}
async function deal(ctx: MutationCtx, orgId: Id<"organizations">, input: string): Promise<Fields | null> {
  const phrase =
    " " +
    normalizedNumbers(input)
      .replace(/[،,;؛!?؟]/gu, " ")
      .replace(/\s+/gu, " ") +
    " ";
  const price = amount(phrase, /(?:سعر(?: البيع)?|السعر|price)(?: is| هو)? ?(?:[:=] ?)?(\d+(?:\.\d+)?)/gu);
  const approval = amount(phrase, /(?:approval|approved|موافق[ةه])(?: is| على| بقيم[ةه])? ?(?:[:=] ?)?(\d+(?:\.\d+)?)/gu);
  const deposit = amount(phrase, /(?:down payment|deposit|دفع[ةه](?: اولى)?) ?(?:[:=] ?)?(\d+(?:\.\d+)?)/gu);
  const months = amount(phrase, /(?<!\d)(\d+) ?(?:months?|شهر|اشهر)/gu);
  const rate = amount(phrase, /(?<!\d)(\d+(?:\.\d+)?) ?(?:%|٪|percent|بالمية)/gu);
  const financed = /(?:finance|approved|approval|تمويل|موافق[ةه]|تقسيط|اقساط|%|٪)/u.test(phrase);
  const cash = /(?: cash | كاش | نقدي | نقدا )/u.test(phrase);
  const employee = /(?: salesperson | employee | through | الموظف | عن طريق | بواسطة | البائع )([\p{L}'-]+)/u.exec(
    phrase,
  )?.[1];
  const phone = / (\+?\d{9,14}) /u.exec(phrase)?.[1];
  const people = phone
    ? []
    : await ctx.db
        .query("customers")
        .withIndex("by_org", (q) => q.eq("orgId", orgId))
        .take(201);
  const customer =
    phone ??
    (people.length <= 200
      ? mention(
          phrase,
          people.filter((p) => !p.isDeleted).map((p) => p.firstName + " " + p.lastName),
        )
      : undefined);
  const cars = await ctx.db
    .query("vehicles")
    .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", "AVAILABLE"))
    .take(201);
  const vehicle =
    cars.length <= 200
      ? mention(
          phrase,
          cars.filter((c) => !c.isDeleted).flatMap((c) => [c.make + " " + c.model, c.model, c.vin?.slice(-6) ?? ""]),
        )
      : undefined;
  if (!customer && !vehicle && !financed && !cash) return null;
  let company: string | undefined, eligibility: string | undefined;
  if (financed) {
    const lenders = await ctx.db
      .query("financeCompanies")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .take(101);
    const statuses = await ctx.db
      .query("orgCustomerStatuses")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .take(101);
    if (lenders.length <= 100)
      company = mention(
        phrase,
        lenders.filter((c) => c.isActive && !c.deactivatedAt).map((c) => c.name),
      );
    if (statuses.length <= 100)
      eligibility = mention(
        phrase,
        statuses.filter((s) => s.isActive).map((s) => s.label),
      );
  }
  return {
    mode: financed === cash ? undefined : financed ? "FINANCED" : "CASH",
    customer,
    vehicle,
    company,
    employee,
    eligibility,
    price,
    approval,
    deposit,
    months,
    rate,
  };
}
export async function localFields(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  intent: AssistantIntent,
  message: string,
): Promise<Fields | null> {
  const input = start.test(words(message)) ? afterCommand(message, start) : message;
  switch (intent) {
    case "customer":
      return contact(input);
    case "task":
      return await task(ctx, orgId, input);
    case "lead":
      return lead(input);
    case "quote":
    case "deal":
      return await deal(ctx, orgId, input);
    case "manageTask":
    case "manageNotification":
      return {};
    default:
      return null;
  }
}

export function choose<T>(items: T[], term: string, label: (item: T) => string): T | undefined {
  const tokens = words(term).split(" ").filter(Boolean);
  if (!tokens.length) return;
  const found = items.filter((item) => {
    const parts = words(label(item)).split(" ");
    return tokens.every((token) => parts.includes(token));
  });
  return found.length === 1 ? found[0] : undefined;
}
