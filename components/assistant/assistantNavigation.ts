import { ACCOUNTING_GROUPS, DUES_PARTS, mayOpenRequests } from "@/components/accounting/accountingParts";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { isNavItemVisible, mainNavigation, navLabelKey, settingsEntry, settingsNavigation } from "@/lib/navigation";

type Page = { href: string; en: string; ar: string; aliases: string[] };
export interface PageAccess {
  pages: Page[];
  allowsPath: (path: string) => boolean;
}
function lookup(locale: "en" | "ar", key: string) {
  const entries: Readonly<Record<string, unknown>> = dictionaries[locale];
  const value = entries[key];
  return typeof value === "string" ? value : "";
}
const normalize = (label: string) =>
  label
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/[أإآ]/gu, "ا")
    .replace(/[\u064b-\u065f\u0640]/gu, "")
    .replace(/\s+/gu, " ")
    .replace(/\.$/u, "");
export function resolvePage(access: PageAccess, name: string) {
  const term = normalize(name);
  if (!term) return;
  const primary = access.pages.filter((page) => [page.en, page.ar].some((label) => normalize(label) === term));
  const matches = primary.length
    ? primary
    : access.pages.filter((page) => page.aliases.some((label) => normalize(label) === term));
  return matches.length === 1 ? matches[0].href : undefined;
}

// Page discovery only. A path never authorizes a query or a write. Each
// page and each Convex function retain the existing record-specific checks.
// `standard` gives the Standard Arabic page names when that wording is on
// screen. The usual Arabic name is still understood.
export function assistantNavigation(
  orgId: string,
  permissions: readonly string[],
  owner: boolean,
  standard?: (key: string) => string,
): PageAccess {
  const has = (permission: string) => permissions.includes(permission);
  const localized = (href: string, key: string, ...aliases: string[]): Page => {
    const ar = lookup("ar", key);
    if (!standard || !ar) return { href, en: lookup("en", key), ar, aliases };
    return { href, en: lookup("en", key), ar: standard(key), aliases: [ar, ...aliases] };
  };
  const pages: Page[] = [];
  for (const item of [...mainNavigation, ...settingsNavigation, settingsEntry]) {
    // These routes have page guards distinct from sidebar placement.
    const visible =
      item.href === "/settings"
        ? owner
        : item.href === "/dashboard"
          ? true
          : item.href === "/team"
            ? has("view:users")
            : isNavItemVisible(item, permissions, owner);
    if (!visible) continue;
    const extra = [lookup("en", item.name), lookup("ar", item.name)].filter(Boolean);
    pages.push(localized(item.href, navLabelKey(item), ...extra));
  }
  pages.push(localized("/messages", "TalkTitle", "messages", "messages inbox", "الرسائل"));
  if (owner)
    pages.push(
      localized("/settings/ads", "AdsSettingsLink", "ads settings"),
      localized("/settings/valuation-companies", "SetValuersTitle"),
    );
  if (has("view:finance")) {
    pages.push({ href: "/suppliers/balances", en: "Supplier balances", ar: "أرصدة الموردين", aliases: [] });
    for (const part of [...Object.values(ACCOUNTING_GROUPS).flat(), ...DUES_PARTS]) {
      // Both pending approval queues on this page require manage:finance.
      if (part === "manual" && !has("manage:finance")) continue;
      if (part === "collection-requests" && !mayOpenRequests(permissions)) continue;
      pages.push(localized("/accounting/" + part, "Books_" + part, part.replaceAll("-", " ")));
    }
  }
  if (has("view:sales")) {
    pages.push(localized("/applications", "FinanceApplications", "applications"));
    pages.push({ href: "/sales/sales", en: "Sold deals", ar: "الصفقات المباعة", aliases: ["sold sales"] });
  }
  const allowed = new Set(pages.map((page) => "/" + orgId + page.href));
  function allowsPath(path: string) {
    const clean = path.replace(/\/$/u, "");
    if (!clean.startsWith("/" + orgId + "/")) return false;
    if (allowed.has(clean)) return true;
    // The only source for a record route is an actual rendered link.
    // Free text cannot supply identifiers or destination URLs.
    const relative = clean.slice(orgId.length + 1);
    if (/^\/ads\/campaigns\/[\w-]+\/leads$/u.test(relative)) return has("view:ads_performance") && has("view:leads");
    if (/^\/(?:sales\/[\w-]+\/(?:deal|print)|applications\/[\w-]+\/deal)$/u.test(relative)) return has("view:sales");
    const record = /^\/(vehicles|customers|leads|suppliers|team)\/[\w-]+$/u.exec(relative);
    return !!record && allowed.has("/" + orgId + "/" + record[1]);
  }
  return { pages, allowsPath };
}
