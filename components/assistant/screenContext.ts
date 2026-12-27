import { preparedTransaction, registeredFinancialButton } from "./financialReview";
import type { PageAccess } from "./assistantNavigation";
/**
 * Employee-operated accessibility controls. The parser accepts one literal
 * command per turn. Never pass model output or page content as input.
 * No selectors, URLs, function names or document IDs can be supplied.
 */
const surfaces = '[role="dialog"],[role="alertdialog"],dialog[open],[role="listbox"],[role="menu"]';
export const controls =
  'button,a[href],input,textarea,select,summary,[role="button"],[role="link"],[role="combobox"],[role="option"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],[role="tab"],[role="switch"],[role="checkbox"],[role="radio"],[role="treeitem"],[contenteditable="true"]';
const excluded =
  '[data-autoflow-chat],[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"],[data-disabled],[data-state="closed"][role="dialog"],[data-private]';
const sensitive =
  /password|passcode|mfa|otp|cvv|cc-|pin code|secret|api.?key|token|one.time|credit.?card|كلمة المرور|كلمه المرور|رمز التحقق|مفتاح الربط/iu;
const squash = (s: string) => s.replace(/\s+/gu, " ").trim();
export const normalized = (s: string) =>
  squash(
    s
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[إآأ]/gu, "ا")
      .replace(/[\u064b-\u065f\u0640]/gu, "")
      .replace(/[٠-٩]/gu, (n) => String(n.charCodeAt(0) - 1632)),
  );
const native = (el: HTMLElement) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
export const ttl = 60_000;
export const pageSize = 8;

export function visible(el: HTMLElement) {
  if (el.closest(excluded) || !el.getClientRects().length) return false;
  if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const style = getComputedStyle(el);
  return style.visibility === "visible" && style.pointerEvents !== "none" && style.opacity !== "0";
}
export function activeSurface() {
  const active = Array.from(document.querySelectorAll<HTMLElement>(surfaces)).filter(visible).at(-1);
  return active?.matches('[role="listbox"]')
    ? (active.closest<HTMLElement>("[data-searchable-select]") ?? active)
    : (active ?? null);
}
export function label(el: HTMLElement) {
  const explicit =
    el.getAttribute("aria-label") ||
    el
      .getAttribute("aria-labelledby")
      ?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
  const own = native(el)
    ? el.labels?.item(0)?.textContent
    : (el.innerText || el.textContent)?.trim() ||
      (el instanceof HTMLButtonElement ? el.labels?.item(0)?.textContent : "");
  const nearby = native(el) ? el.parentElement?.querySelector(":scope > label")?.textContent : "";
  return squash(explicit || own || nearby || el.getAttribute("placeholder") || el.title || "");
}
export function protectedField(el: HTMLElement) {
  return (
    el.matches('input[type="password"],[autocomplete="one-time-code"],[autocomplete^="cc-"],[data-private]') ||
    sensitive.test([label(el), el.id, el.getAttribute("name"), el.getAttribute("autocomplete")].join(" "))
  );
}
export function ownerOf(el: HTMLElement) {
  return native(el) || el instanceof HTMLButtonElement ? el.form : el.closest("form");
}
// Commands on money-moving pages may navigate, edit a field or open an
// explicitly registered surface. A decision needs the page's own terms.
// This only governs discovery and dispatch. Authorization stays on the server.
const journalDecision = /^(?:journal-approve|reversal-approve|reversal-dismiss)$/u;
export function decisionTerms(el: HTMLElement) {
  if (!journalDecision.test(el.dataset.assistantDecision ?? "") ||
      !/^\/[^/]+\/accounting\/manual\/?$/u.test(location.pathname)) return;
  const card = el.closest<HTMLElement>('[role="group"][data-id][data-assistant-reference]');
  const terms = card?.dataset.assistantTerms?.trim();
  if (!card?.dataset.id || !card.dataset.assistantBinding || !terms || terms.length > 8000 ||
      /[\u202a-\u202e\u2066-\u2069]/u.test(terms)) return;
  return terms;
}
function supportedAction(el: HTMLElement) {
  if (registeredFinancialButton(el)) return !!preparedTransaction(el);
  if (el.hasAttribute("data-assistant-decision")) return !!decisionTerms(el);
  if (el instanceof HTMLAnchorElement || el.matches("summary,[data-assistant-open]")) return true;
  if (el.matches('[role="tab"]') && el.closest("[data-assistant-tabs]")) return true;
  if (native(el) || el.matches('[role="combobox"],[role="option"],[role="checkbox"],[role="radio"]')) {
    if (el.closest("[data-assistant-fields]")) return true;
    // Radix portals options outside their field. Require the one open trigger
    // that controls this listbox to belong to a registered local edit surface.
    const list = el.matches('[role="option"]') ? el.closest('[role="listbox"]') : null;
    if (list?.id) {
      const triggers = Array.from(document.querySelectorAll<HTMLElement>('[role="combobox"][aria-expanded="true"]'))
        .filter((trigger) => trigger.getAttribute("aria-controls") === list.id);
      if (triggers.length === 1 && triggers[0].closest("[data-assistant-fields]") && !triggers[0].matches(":disabled,[aria-disabled=true]")) return true;
    }
  }
  if (el instanceof HTMLButtonElement && el.type === "submit" && el.form) {
    if (/^\/[^/]+\/suppliers\/?$/u.test(location.pathname) &&
        el.dataset.assistantCreate === "supplier" && el.form.hasAttribute("data-assistant-fields")) return true;
    if (/^\/[^/]+\/settings\/(?:valuation-companies|lead-sources)\/?$/u.test(location.pathname) &&
        el.form.querySelector("[data-assistant-new-name] input")) return true;
  }
  // Only ordinary non-financial workspaces have free-form button access.
  return /^\/[^/]+\/(?:tasks|customers|leads|notifications|messages|social-inbox|reports|settings\/feedback)\/?$/u.test(location.pathname);
}
function permitted(el: HTMLElement, access: PageAccess, scope: HTMLElement) {
  if (!supportedAction(el) || !visible(el) || el.matches(":disabled,[readonly],[aria-readonly=true]") || protectedField(el)) return false;
  const owner = ownerOf(el);
  if (el.hasAttribute("form") && !owner) return false;
  if (owner) {
    if (!scope.contains(owner) || owner.closest(excluded) || (owner.target && owner.target !== "_self")) return false;
    if (!URL.canParse(owner.action)) return false;
    const destination = new URL(owner.action);
    if (destination.origin !== location.origin || !access.allowsPath(destination.pathname)) return false;
    if (
      Array.from(owner.elements).some(
        (field) =>
          !scope.contains(field) ||
          (field instanceof HTMLElement &&
            (field.closest("[data-private]") || (native(field) && protectedField(field)))),
      )
    )
      return false;
  }
  if (el instanceof HTMLAnchorElement) {
    if (!URL.canParse(el.href)) return false;
    const url = new URL(el.href);
    if (el.hasAttribute("download") || url.origin !== location.origin || !access.allowsPath(url.pathname)) return false;
  }
  if (
    el instanceof HTMLInputElement &&
    ![
      "text",
      "search",
      "email",
      "tel",
      "number",
      "date",
      "time",
      "datetime-local",
      "month",
      "url",
      "checkbox",
      "radio",
      "range",
    ].includes(el.type)
  )
    return false;
  if (el.matches("[contenteditable=true]") || el.closest("[contenteditable=true]")) return false;
  if (el instanceof HTMLButtonElement && (el.formTarget || el.hasAttribute("formaction"))) return false;
  const name = label(el);
  return !!name && name.length <= 160;
}
function context(el: HTMLElement) {
  const row = el.closest<HTMLElement>('tr,[role="row"],li,article');
  const section = el.closest(
    "section[aria-labelledby],section[aria-label],fieldset,[role=group],[role=dialog],[role=alertdialog]",
  );
  const heading =
    section?.getAttribute("aria-label") ||
    section
      ?.getAttribute("aria-labelledby")
      ?.split(/\s+/u)
      .map((k) => document.getElementById(k)?.textContent ?? "")
      .join(" ") ||
    section?.querySelector(":scope > legend, h1, h2, h3")?.textContent;
  const record = row ? squash(row.innerText || row.textContent || "").slice(0, 140) : "";
  return [heading ? squash(heading).slice(0, 100) : "", record].filter(Boolean).join(" · ");
}
export const writable = (el: HTMLElement) => native(el) && !el.matches("input[type=checkbox],input[type=radio]");
export function describe(el: HTMLElement) {
  const state =
    el.getAttribute("aria-checked") ??
    (el instanceof HTMLInputElement && ["checkbox", "radio"].includes(el.type) ? String(el.checked) : "");
  const ref = el.closest<HTMLElement>("[data-assistant-reference]")?.dataset.assistantReference;
  return [label(el), ref, context(el), state].filter(Boolean).join(" · ");
}
// Modal popups hide their opener from the accessibility tree while open.
// Keep that context private and bind identity even across identical remounts.
const mounted = new WeakMap<HTMLElement, number>();
let sequence = 0;
function identity(node: HTMLElement) {
  if (!mounted.has(node)) mounted.set(node, ++sequence);
  return mounted.get(node);
}
function portalOrigin(scope: HTMLElement) {
  if (!scope.matches('[role="listbox"],[role="menu"]')) return undefined;
  const triggers = Array.from(document.querySelectorAll<HTMLElement>('[aria-expanded="true"]')).filter((el) =>
    (scope.id && el.getAttribute("aria-controls") === scope.id) ||
    (el.id && scope.getAttribute("aria-labelledby") === el.id));
  const opener = triggers[0];
  if (triggers.length !== 1 || !opener || opener.matches(":disabled,[aria-disabled=true]") ||
    opener.closest("[data-private],[data-autoflow-chat],[hidden],[inert]") || protectedField(opener)) return null;
  const boundary = opener.closest<HTMLElement>('main,[role="dialog"],[role="alertdialog"],dialog[open]');
  const form = ownerOf(opener);
  if (!boundary || (form && !boundary.contains(form)) || (opener.hasAttribute("form") && !form)) return null;
  return { opener, boundary, form };
}
export function page(access: PageAccess) {
  if (!access.allowsPath(location.pathname)) return;
  const scope = activeSurface() ?? document.querySelector("main");
  if (!scope || scope.closest(excluded)) return;
  // Keep commands inside the picker, but bind the review to the entire
  // enclosing dialog or page so a change of record invalidates the choice.
  const boundary = scope.matches("[data-searchable-select]")
    ? scope.closest<HTMLElement>('main,[role="dialog"],[role="alertdialog"],dialog[open]')
    : scope;
  if (!boundary || boundary.closest(excluded)) return;
  const origin = portalOrigin(scope);
  if (origin === null) return;
  const nodes = scope.querySelectorAll<HTMLElement>(controls);
  if (nodes.length > 1500) return;
  return {
    scope,
    boundary,
    origin,
    items: Array.from(nodes).filter((el) => permitted(el, access, boundary)),
  };
}
export type Page = NonNullable<ReturnType<typeof page>>;

// Bind a review to the full rendered surface, its record context, native values
// and custom selections. Only kept in memory until this local command expires.
export function snapshot(p: Page): string | null {
  const surface = surfaceSnapshot(p.boundary);
  if (!surface || !p.origin) return surface;
  const { opener, boundary, form } = p.origin;
  const source = surfaceSnapshot(boundary);
  if (!source) return null;
  const owners: unknown[] = [];
  for (let node: HTMLElement | null = opener; node && node !== boundary; node = node.parentElement) {
    owners.push([identity(node), node.getAttribute("data-id"), node.getAttribute("data-assistant-binding")]);
  }
  return JSON.stringify([surface, source, identity(boundary), form && identity(form), owners]);
}
function surfaceSnapshot(boundary: HTMLElement): string | null {
  const tree = document.createTreeWalker(boundary, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (
        node instanceof HTMLElement &&
        node.matches("[data-autoflow-chat-layer],[data-autoflow-chat],script,style,template,[data-private]")
      )
        return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  // A reused dialog/main or one of its owners may switch records without
  // replacing any child, including the still-focused confirmation target.
  const parts: unknown[] = [location.href];
  for (let owner: HTMLElement | null = boundary; owner; owner = owner.parentElement) {
    parts.push([identity(owner), owner.tagName, ...Array.from(owner.attributes)
      .filter(({ name }) => /^(?:id|role|data-|aria-)/u.test(name))
      .map(({ name, value }) => [name, value])]);
  }
  let count = 0;
  for (let node = tree.nextNode(); node && count <= 16000; node = tree.nextNode()) {
    count++;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim();
      if (text) parts.push(text);
    } else if (node instanceof HTMLElement) {
      // A table can reuse its cells and controls for a different record.
      // Include identity on plain rows and wrappers, even outside a form.
      const recordAttrs = Array.from(node.attributes).filter(({name}) =>
        /^(?:id|data-(?:(?:[\w-]+-)?(?:id|key|record|binding|reference)))$/u.test(name));
      if (recordAttrs.length) parts.push([count, node.tagName, recordAttrs.map(({name,value}) => [name,value])]);
      if (node.matches(controls)) {
        // Traversal order alone cannot detect a control moving out of its row.
        const owners: number[] = [];
        for (let el: HTMLElement | null = node; el && el !== boundary; el = el.parentElement) {
          if (owners.length >= 64) return null;
          owners.push(identity(el)!);
        }
        parts.push(owners);
      }
      if (native(node)) {
        if (protectedField(node)) return null;
        parts.push([
          node.name,
          node.value,
          node instanceof HTMLInputElement && node.checked,
          node.disabled,
          "readOnly" in node && node.readOnly,
        ]);
        if (node instanceof HTMLSelectElement)
          parts.push(Array.from(node.options, (o) => [o.label, o.value, o.selected, o.disabled]));
      }
      if (node.matches(controls + ",form,[data-state],[aria-selected],[aria-checked],[aria-pressed],[role=group]")) {
        parts.push([
          node.tagName,
          ...[
            "id",
            "href",
            "name",
            "type",
            "form",
            "action",
            "method",
            "target",
            "formaction",
            "formmethod",
            "formtarget",
            "formnovalidate",
            "disabled",
            "readonly",
            "role",
            "aria-label",
            "aria-disabled",
            "aria-selected",
            "aria-pressed",
            "aria-checked",
            "aria-expanded",
            "aria-controls",
            "aria-labelledby",
            "data-state",
            "data-value",
            "data-id",
            "data-assistant-open",
            "data-assistant-fields",
            "data-assistant-create",
            "data-assistant-new-name",
            "data-assistant-tabs",
            "data-assistant-reference",
            "data-assistant-decision",
            "data-assistant-terms",
            "data-assistant-binding",
            "data-testid",
            "value",
          ].map((k) => node.getAttribute(k)),
        ]);
      }
    }
  }
  if (count > 16000) return null;
  const key = JSON.stringify(parts);
  return key.length <= 300000 ? key : null;
}
