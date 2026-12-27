// Only a mounted AutoFlow dialog can register its own submit button.
// Nothing in a transcript, model response or data attribute selects a writer.
const collections = ["accounting/dues", "accounting/drawer", "accounting/cheques"];
const routes = {
  expense: ["expenses"],
  payment: collections,
  cheque: collections,
  receivable: collections,
};
type Operation = keyof typeof routes;
type Intent = {
  binding: unknown;
  details: readonly (string | undefined | null)[];
  submit: () => void | Promise<void>;
};
type Registration = { org: string; operation: Operation; read: (button: HTMLButtonElement) => Intent | null };
const buttons = new WeakMap<HTMLElement, Registration>();

export function financialButton(org: string | undefined | null, operation: Operation, read: Registration["read"]) {
  let current: HTMLButtonElement | null = null;
  return (button: HTMLButtonElement | null) => {
    if (current) buttons.delete(current);
    current = button;
    if (button && org) buttons.set(button, { org, operation, read });
  };
}

export function registeredFinancialButton(el: HTMLElement) {
  return buttons.has(el);
}

export function preparedTransaction(el: HTMLElement) {
  const entry = buttons.get(el);
  if (!entry || !(el instanceof HTMLButtonElement) || !el.closest('[role="dialog"]') || el.matches(":disabled")) return null;
  const { org, operation, read } = entry;
  const path = location.pathname.replace(/\/$/u, "");
  try {
    const intent = read(el);
    if (!intent) return null;
    if (!routes[operation].some((route) => path === "/" + org + "/" + route)) return null;
    // Keep entered text on a single line per detail. Reject misleading direction overrides.
    const terms = intent.details.filter(Boolean).map((s) => s?.replace(/\s+/gu, " ").trim()).join("\n");
    if (!terms.trim() || terms.length > 4000 || /[\u202a-\u202e\u2066-\u2069]/u.test(terms)) return null;
    const signature = JSON.stringify([location.href, operation, org, intent.binding, intent.details]);
    return { signature, terms, submit: intent.submit };
  } catch {
    return null;
  }
}
