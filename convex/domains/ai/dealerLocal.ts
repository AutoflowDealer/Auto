import type { MutationCtx } from "../../_generated/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { Fields } from "./dealerFields";
import { directoryKey, literalTarget, permitsPaidExtraction, saleEvidence, saleMode, salesInstruction, unsafeNumbers, words, type AssistantIntent } from "./assistantScope";
import { containsOperation, financingNarrative } from "./dealerBatchInput";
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
// Convert grouped and spoken amounts only inside a labelled money field.
// A car, customer or lender called "1,500" must not become record "1500".
const moneyAfterLabel = /^(الفين|\d+ ?(?:الف|thousand)|(?:\d{1,3}(?:[,٬]\d{3})+|\d+)(?:[.٫]\d{1,3})?)(?: (?:jod|dinars?|دينار|دنانير))?(?= |$)/u;
function normalizedNumbers(amount: string) {
  if (amount === "الفين") return 2000;
  const thousands = /^(\d+) ?(?:الف|thousand)$/u.exec(amount);
  return thousands ? Number(thousands[1]) * 1000 : Number(amount.replace(/[,٬]/gu, "").replace("٫", "."));
}
const financialFields = [
  ["price", /^(?:price|السعر|ب?سعر(?: البيع)?)(?: is| هو)?(?: | ?[:=] ?)/u],
  ["approval", /^(?:approval|approved|(?:ال)?موافق[ةه])(?: is| على| بقيم[ةه])?(?: | ?[:=] ?)/u],
  ["deposit", /^(?:down payment|deposit|دفع[ةه](?: اولى)?)(?: | ?[:=] ?)/u],
  ["months", /^(\d+) ?(?:months?|شهر|اشهر)(?= |$)/u],
  ["rate", /^(\d+(?:[.٫]\d{1,3})?) ?(?:%|٪|percent|بالمية)(?= |$)/u],
] as const;
const identityFields = [
  ["customer", /^(?:for |customer |للعميل |للزبون |ل|ال)/u],
  ["vehicle", /^(?:on |car |vehicle |السيار[ةه] |سيار[ةه] |ال)/u],
  ["company", /^(?:with |شرك[ةه] |ال)/u],
  ["eligibility", /^ال/u],
] as const;

function financialTerm(rest: string) {
  for (const [key, pattern] of financialFields) {
    const match = pattern.exec(rest);
    if (!match) continue;
    const length = match[0].length;
    if (key === "months" || key === "rate")
      return { key, value: normalizedNumbers(match[1]), length };
    const tail = rest.slice(length);
    const amount = moneyAfterLabel.exec(tail);
    // Reserve a whole unclear price, even if its prefix looks valid.
    // Only a final numeric expression can take the missing-price path.
    if (key === "price" && amount?.[0] !== tail &&
        /^(?:\d+(?:[.,٫٬]\d+)*k?|\d+ ?الف و ?(?:نص|نصف))$/u.test(tail))
      return { key, value: null, length: rest.length };
    if (amount) return { key, value: normalizedNumbers(amount[1]), length: length + amount[0].length };
  }
}

// Reserve the complete financial spans before searching any directory.
// Names never straddle a price and a term cannot be a phone, VIN or model.
type SaleTerms = { fields: Fields; groups: { text: string; afterMoney: boolean }[] };
function saleTerms(body: string): SaleTerms | null {
  const fields: Fields = {};
  const groups: SaleTerms["groups"] = [];
  let start = 0, afterMoney = false;
  for (let at = 0; at < body.length;) {
    const term = financialTerm(body.slice(at));
    if (!term) {
      const space = body.indexOf(" ", at);
      if (space < 0) break;
      at = space + 1;
      continue;
    }
    if (fields[term.key] != null) return null;
    if (term.value !== null && !Number.isSafeInteger(Math.round(term.value * 1000))) return null;
    fields[term.key] = term.value;
    if (at > start) groups.push({ text: body.slice(start, at - 1), afterMoney });
    afterMoney = term.key !== "rate" && term.key !== "months";
    at += term.length + 1;
    start = at;
  }
  if (start < body.length) groups.push({ text: body.slice(start), afterMoney });
  return { fields, groups };
}

function consumeField(rest: string, labels: Fields, fields: Fields, afterMoney: boolean) {
  const token = rest.split(" ", 1)[0];
  const mode = saleMode(token);
  if (mode) {
    if (fields.mode) return 0;
    fields.mode = mode;
    return token.length;
  }
  // An explicit assignee ("الموظف خالد") takes precedence over a
  // standalone customer eligibility label such as "موظف".
  const employee = /^(?:salesperson|employee|through|الموظف|عن طريق|بواسطة|البائع) ([\p{L}'-]+)(?= |$)/u.exec(rest);
  if (employee) {
    if (fields.employee || containsOperation(employee[1])) return 0;
    fields.employee = employee[1];
    return employee[0].length;
  }
  for (const [key, prefix] of identityFields) {
    const label = labels[key];
    if (!label) continue;
    const before = prefix.exec(rest)?.[0] ?? "";
    // "25 thousand 500" has no separate target. "25 thousand car 500"
    // does. An article alone is not a field label. Percent and month
    // suffixes are already unambiguous in the first pass.
    if (afterMoney && !before.endsWith(" ")) continue;
    for (const phrase of afterMoney ? [before + label] : [label, before + label]) {
      if (rest !== phrase && !rest.startsWith(phrase + " ")) continue;
      if (fields[key]) return 0;
      fields[key] = label;
      return phrase.length;
    }
  }
  return 0;
}

function saleFields({ fields, groups }: SaleTerms, labels: Fields): Fields | null {
  for (const { text, afterMoney } of groups) {
    let rest = text;
    // At most one mode, one employee and four other identities.
    for (let i = 0; rest && i < 6; i++) {
      const length = consumeField(rest, labels, fields, afterMoney && i === 0);
      if (!length) return null;
      rest = rest.slice(length).trimStart();
    }
    if (rest) return null;
  }
  if (!fields.mode && (fields.approval != null || fields.rate != null || fields.company)) fields.mode = "FINANCED";
  return fields;
}
// An Arabic prefix can also belong to the registered name. Use every
// accepted reading both here and in the directory collision check.
function readings(term: string) {
  return [term, "ل" + term, "ال" + term];
}

// Select only a unique phrase actually spoken. The review layer subsequently
// checks the matching row, scope and availability again on every revision.
function mention(sentence: string, labels: string[]): string | undefined {
  const found = new Set<string>();
  for (const label of labels) {
    const term = words(label);
    if (!term || term.length > 100) continue;
    if (readings(term).some(value => sentence.includes(" " + value + " "))) found.add(term);
  }
  const all = [...found];
  const longest = all.filter(
    (term) => !all.some((other) => term !== other && (" " + other + " ").includes(" " + term + " ")),
  );
  return longest.length === 1 ? longest[0] : undefined;
}
async function deal(ctx: MutationCtx, orgId: Id<"organizations">, input: string): Promise<Fields | null> {
  const narrative = financingNarrative(input);
  if (narrative !== null) return narrative || null;
  const instruction = salesInstruction(input);
  if (!instruction) return null;
  const body = instruction.body.replace(/\.$/u, "");
  if (instruction.intent === "quote" && /^\d/u.test(body)) return null;
  const bodyWithMode = (instruction.mode ? instruction.mode + " " : "") + body;
  const terms = saleTerms(bodyWithMode);
  if (!terms) return null;
  // words() canonicalizes spaces within labels. A double space keeps two
  // groups apart even when the last and first words form a known name.
  const phrase = " " + terms.groups.map(group => group.text).join("  ") + " ";
  const { financed } = saleEvidence(bodyWithMode);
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
  return saleFields(terms, { customer, vehicle, company, eligibility });
}

// Older uncompleted sale rows have no way to distinguish accidental opener
// amounts from deliberate later answers. Never promote them on correction.
export const SALE_MODEL = "local-sale-v2";

export function saleHelp(ar: boolean) {
  return { kind:"blocked" as const, text: ar
    ? "أرسل صفقة واحدة مع اسم العميل والسيارة. اكتب المبلغ كاملًا مثل «السعر ٢٥٥٠٠»، واذكر «السيارة» قبل الموديل إذا جاء بعده. لم يتم الحفظ."
    : "Send one sale with the customer and vehicle. Write the full amount as “price 25500”. Use “car” before a model that follows it. Nothing saved." };
}

// Revalidate the original wording of unfinished reviews, including edits.
// Never replace a later correction with a newly extracted value. Initial
// local fields already passed deal() in this same mutation.
export async function singleReviewProblem(ctx: MutationCtx, row: Doc<"aiAssistantProposals">, intent: AssistantIntent, fields: Fields) {
  const { orgId, message, conversation } = row;
  if (!conversation) throw Error("Missing review");
  const { ar, state } = conversation;
  if (intent === "expense" && (!permitsPaidExtraction(message) ||
      (state === "review" && !conversation.snapshot.startsWith("[2,"))))
    return { kind:"blocked" as const, text:ar ? "اكتب المبلغ مع العملة وحاول مرة ثانية."
      : "Include the currency with the amount and try again." };
  if (intent === "deal" || intent === "quote") {
    if (row.model !== SALE_MODEL) return saleHelp(ar);
    const lender = fields.company && words(fields.company).replace(/ (?:لل?تمويل|financ(?:e|ing))$/u, "");
    const labels = [fields.customer, fields.vehicle, fields.employee, fields.eligibility, lender];
    if (labels.some(label => label && (unsafeNumbers(label) || containsOperation(words(label))))) return saleHelp(ar);
    if (state !== "reading" && !await deal(ctx, orgId, message)) return saleHelp(ar);
  }
  return null;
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
      return await deal(ctx, orgId, message);
    case "manageTask":
    case "manageNotification":
      return {};
    default:
      return null;
  }
}

// Form every allowed reading before dropping punctuation. A prefix
// attached to "#1" is itself a token after splitting "ال#1". Include
// both orders for compound labels and for aliases inside a vehicle name.
// These keys can only make a selection ambiguous, never authorize one.
function collisionTokens(label: string) {
  const spoken = words(label).split(" ").flatMap(readings);
  const parts = directoryKey(label).split(" ").flatMap(readings);
  return new Set([...parts, ...directoryKey(spoken.join(" ")).split(" ")]);
}

export function choose<T>(items: T[], term: string, label: (item: T) => string): T | undefined {
  const termText = literalTarget(term);
  const possible = directoryKey(term).split(" ");
  if (!termText || !possible[0]) return;
  const found = items.filter(item => {
    const parts = collisionTokens(label(item));
    return possible.every(token => readings(token).some(value => parts.has(value)));
  });
  if (found.length !== 1) return;
  const literal = literalTarget(label(found[0]))?.split(" ");
  return literal && termText.split(" ").every(token => literal.includes(token)) ? found[0] : undefined;
}
