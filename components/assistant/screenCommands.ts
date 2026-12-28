import { preparedTransaction, registeredFinancialButton } from "./financialReview";
import type { PageAccess } from "./assistantNavigation";
import { normalized, ttl, pageSize, visible, label, protectedField, ownerOf, decisionTerms, writable, describe, page, type Page, snapshot } from "./screenContext";
import { wordingFor } from "./standardWording";
export { activeSurface } from "./screenContext";
export type ScreenList = {
  scope: HTMLElement;
  shown: HTMLElement[];
  signature: string;
  expires: number;
  offset: number;
  filter: string;
};
export type ScreenReview = {
  target: HTMLElement;
  owner: HTMLFormElement | null;
  scope: HTMLElement;
  signature: string;
  value?: string;
  description: string;
  subject: string;
  financialSignature?: string;
  expires: number;
  used: boolean;
};
export type ScreenReply = {
  text: string;
  review?: ScreenReview;
  listing?: ScreenList;
};
function same(p: Page, previous: { scope: HTMLElement; signature: string; expires: number }) {
  return previous.expires > Date.now() && previous.scope === p.scope && previous.signature === snapshot(p);
}
export function screenCommand(message: string, access: PageAccess, ar: boolean, listing?: ScreenList, standard = false): ScreenReply {
  const l = wordingFor(ar, standard);
  const p = page(access);
  const stale = {
    text: l("List the controls again on the current page.", "اعرض عناصر الصفحة من جديد."),
  };
  const help = l(
    "Say “controls”, then “use 2” or “fill 2 with Ali”.",
    "احكِ «الأزرار»، بعدها «اختر ٢» أو «عبّي ٢ بقيمة علي».",
  );
  if (!p) return { text: l("This page is unavailable.", "الصفحة مش متاحة.") };
  const input = message.trim();
  const command = normalized(input);
  const contents = /^(?:controls|fields|الازرار|الحقول|العناصر)(?: (.+))?$/u.exec(command);
  const step = ["more", "next", "التالي", "المزيد"].includes(command)
    ? 1
    : ["back", "previous", "السابق"].includes(command)
      ? -1
      : 0;
  if (contents || step) {
    if (step && (!listing || !same(p, listing))) return stale;
    const filter = contents?.[1] ?? (step ? (listing?.filter ?? "") : "");
    // A dialog title may repeat a button label. Match controls by their
    // own name first and only search the surrounding record as a fallback.
    const exact = filter ? p.items.filter((el) => normalized(label(el)) === filter) : [];
    const matches = exact.length ? exact : p.items.filter((el) => !filter || normalized(describe(el)).includes(filter));
    const offset = step
      ? Math.max(
          0,
          Math.min(
            Math.floor(Math.max(0, matches.length - 1) / pageSize) * pageSize,
            (listing?.offset ?? 0) + step * pageSize,
          ),
        )
      : 0;
    const shown = matches.slice(offset, offset + pageSize);
    const signature = snapshot(p);
    if (!signature || !shown.length)
      return {
        text: l("No matching controls available here.", "ما في عناصر مطابقة متاحة هون."),
      };
    return {
      listing: {
        scope: p.scope,
        signature,
        shown,
        offset,
        filter,
        expires: Date.now() + ttl,
      },
      text: [
        ...shown.map(
          (el, i) => i + 1 + ". " + (writable(el) ? l("Fill", "عبّي") : l("Use", "اختر")) + " · " + describe(el),
        ),
        offset ? l("Previous", "السابق") : "",
        offset + pageSize < matches.length ? l("More", "المزيد") : "",
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }
  const body = /^(?:fill|set|عبي|عبّي|املأ|اكتب)\s+(\S.*)$/iu.exec(input)?.[1];
  // A separator can occur in either the label or the new value. Accept
  // exactly one interpretation against the controls currently available.
  const choices = body
    ? Array.from(body.matchAll(/=| to | with | بقيمة /giu), (m) => {
        const key = body.slice(0, m.index).trim();
        const val = body.slice(m.index + m[0].length).trim();
        return { key, val };
      }).filter(
        ({ key, val }) =>
          val &&
          (/^[1-8]$/u.test(normalized(key)) ||
            p.items.some(
              (el) => writable(el) && [label(el), describe(el)].some((s) => normalized(s) === normalized(key)),
            )),
      )
    : [];
  const fill = choices.length === 1 ? choices[0] : undefined;
  const clear = /^(?:clear|امسح)\s+(\S.*)$/iu.exec(input);
  const open = /^(?:open|افتح)\s+(\S.*)$/iu.exec(input);
  const use = /^(?:use|choose|press|اختر|اختار|اضغط)\s+(\S.*)$/iu.exec(input);
  const name = fill?.key ?? open?.[1] ?? use?.[1] ?? clear?.[1];
  if (!name) return { text: help };
  const n = normalized(name);
  const numbered = /^[1-8]$/.test(n);
  if ((numbered || use) && (!listing || !same(p, listing))) return stale;
  const candidates = numbered
    ? (listing?.shown.slice(Number(n) - 1, Number(n)) ?? [])
    : use
      ? (listing?.shown ?? [])
      : p.items;
  const matches = candidates.filter(
    (el) =>
      p.items.includes(el) &&
      writable(el) === !!(fill || clear) &&
      (!open || el instanceof HTMLAnchorElement) &&
      (numbered || [label(el), describe(el)].some((s) => normalized(s) === n)),
  );
  const el = matches[0];
  if (!el || matches.length !== 1) return { text: help };
  const key = normalized(describe(el));
  const alternatives = p.items.filter(
    (other) =>
      writable(other) === writable(el) &&
      (normalized(describe(other)) === key || (!numbered && normalized(label(other)) === n)),
  );
  if (alternatives.length !== 1)
    return {
      text: l(
        "The controls match more than one record. Narrow the page first.",
        "نفس الخيار ظاهر لأكثر من سجل. حدّد السجل بالصفحة أولاً.",
      ),
    };
  const value = clear ? "" : fill?.val;
  const signature = snapshot(p);
  if (!signature) return stale;
  const form = el instanceof HTMLButtonElement && el.type === "submit" ? el.form : null;
  const creation = form && (el.dataset.assistantCreate || form.querySelector("[data-assistant-new-name]"));
  const financial = preparedTransaction(el);
  if (registeredFinancialButton(el) && !financial) return stale;
  const terms = financial ? financial.terms : creation
    ? Array.from(form.querySelectorAll<HTMLInputElement>("input,textarea,select"))
        .filter((field) => visible(field) && !protectedField(field) && field.value && label(field))
        .map((field) => [label(field), field.value].join(" · ")).join("\n")
    : decisionTerms(el);
  if (creation && (!terms || terms.length > 4000)) return stale;
  const subject = describe(el);
  const description = subject + (terms ? "\n" + terms : "") + (value !== undefined ? " ← " + (value || l("clear", "مسح")) : "");
  el.scrollIntoView?.({ block: "center", inline: "nearest" });
  return {
    review: {
      target: el,
      owner: ownerOf(el),
      scope: p.scope,
      signature,
      value,
      description,
      subject,
      financialSignature: financial?.signature,
      expires: Date.now() + ttl,
      used: false,
    },
    text: [
      l("Check the page. This may save or send immediately.", "راجع الصفحة. ممكن ينحفظ أو ينبعث فوراً."),
      description,
    ].join("\n"),
  };
}
export function applyScreenReview(review: ScreenReview, access: PageAccess): boolean {
  if (review.used) return false;
  review.used = true;
  const { target: el, value } = review;
  const p = page(access);
  if (
    !p ||
    !el.isConnected ||
    !p.items.includes(el) ||
    ownerOf(el) !== review.owner ||
    !same(p, review) ||
    review.subject !== describe(el)
  )
    return false;
  if (value === undefined) {
    if (writable(el)) return false;
    if (review.financialSignature || registeredFinancialButton(el)) {
      const fresh = preparedTransaction(el);
      if (!fresh || fresh.signature !== review.financialSignature) return false;
      // Call the same guarded handler with the exact values just inspected.
      // The dialog owns the busy, error, replay and success states.
      void fresh.submit();
      return true;
    }
    // Radix automatic tabs select on focus. One Enter without a preceding
    // focus event also handles manual tabs without dispatching a second change.
    if (el.matches('[role="tab"][data-state]')) {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
      return true;
    }
    if (
      !el.closest("[data-searchable-select]") &&
      el.matches(
        '[role="option"],[role="combobox"],[aria-haspopup="menu"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]',
      )
    ) {
      el.focus({ preventScroll: true });
      const key = el.matches('[role="combobox"],[aria-haspopup="menu"]') ? "ArrowDown" : "Enter";
      el.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          code: key,
          bubbles: true,
          cancelable: true,
        }),
      );
    } else el.click();
    return true;
  }
  if (el instanceof HTMLSelectElement) {
    const wanted = normalized(value);
    const bank = el.hasAttribute("data-assistant-bank");
    const options = Array.from(el.options).filter((o) => {
      if (o.matches(":disabled")) return false;
      // A spoken bank name and currency omit the visual separator. Require
      // both parts and one unique match across the original and spoken labels.
      return normalized(o.label) === wanted ||
        (bank && normalized(o.label.replace(/ · ([A-Z]{3})$/u, " $1")) === wanted);
    });
    if (options.length !== 1) return false;
    el.value = options[0].value;
  } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (!setter) return false;
    const test = el.cloneNode(false);
    if (test instanceof HTMLInputElement) {
      test.value = value;
      if (test.value !== value) return false;
    }
    setter.call(el, value);
  } else return false;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}
