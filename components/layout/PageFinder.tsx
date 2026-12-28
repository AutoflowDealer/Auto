import { useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { dictionaries, type TranslationKey } from "@/lib/i18n/dictionaries";
import { navLabelKey, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";

// Tatweel (U+0640) and the Arabic harakat U+064B to U+065F, listed one by one:
// a regex class holding combining marks is flagged (typescript:S5868).
const STRIPPED_MARKS = /\u0640|\u064b|\u064c|\u064d|\u064e|\u064f|\u0650|\u0651|\u0652|\u0653|\u0654|\u0655|\u0656|\u0657|\u0658|\u0659|\u065a|\u065b|\u065c|\u065d|\u065e|\u065f/g;

export const normalize = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(STRIPPED_MARKS, "");

function matches(items: NavItem[], term: string, t: (key: string) => string) {
  const exact: NavItem[] = [];
  const partial: NavItem[] = [];
  for (const item of items) {
    // Both the menu wording and the page's own name, in both languages and in
    // the wording on screen, which can be Standard Arabic.
    const keys: string[] = [item.name, navLabelKey(item)];
    if (item.name === "Billing") keys.push("BillingManagePlan");
    const labels = keys.flatMap((name) => {
      const key = name as TranslationKey;
      return [dictionaries.en[key], dictionaries.ar[key], t(key)];
    });
    const names = labels.filter(Boolean).map(normalize);
    if (names.includes(term)) exact.push(item);
    else if (names.some((name) => name.includes(term))) partial.push(item);
  }
  return [...exact, ...partial];
}

// Filter already-authorized links locally. Keep ordinary link semantics and tab order.
export function PageFinder({
  items,
  limit = Infinity,
  renderItem,
  children,
}: {
  items: NavItem[];
  /** The most results to show; the rest take a longer name. A full name always comes first. */
  limit?: number;
  renderItem: (item: NavItem, reset: () => void) => ReactNode;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  if (items.length < 2) return children;
  const term = normalize(query);
  const found = term ? matches(items, term, t) : [];
  const results = found.slice(0, limit);
  const more = found.length > results.length;
  const reset = () => setQuery("");
  function clear() {
    reset();
    field.current?.focus();
  }
  return (
    <>
      <div className="mb-2 flex items-center rounded-xl border border-input bg-(--shell-page) ps-3.5 focus-within:border-transparent focus-within:ring-2 focus-within:ring-ring">
        <input
          ref={field}
          data-page-finder=""
          type="search"
          autoComplete="off"
          spellCheck={false}
          aria-label={t("NavFindPage")}
          placeholder={t("NavFindPage")}
          className="min-h-(--nav-finder) min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground placeholder:opacity-100 md:text-[15px] [&::-webkit-search-cancel-button]:hidden"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape" && query) {
              e.preventDefault();
              clear();
            }
            if (e.key === "Enter" && results.length) {
              e.preventDefault();
              list.current?.querySelector("a")?.click();
            }
          }}
        />
        {query && (
          <button
            type="button"
            aria-label={t("ClearSearch")}
            onClick={clear}
            className="grid size-(--nav-finder) place-items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={17} aria-hidden />
          </button>
        )}
      </div>
      <p
        role="status"
        className={cn(
          more && "px-1 pb-1 text-xs text-muted-foreground",
          term && !found.length && "p-3 text-[15px] text-muted-foreground",
          !more && (!term || found.length > 0) && "sr-only",
        )}
      >
        {term && !found.length && t("NavNoMatch")}
        {more &&
          t("NavMoreMatches")
            .replace("{shown}", String(results.length))
            .replace("{count}", String(found.length))}
        {found.length > 0 && !more && t("NavMatches") + " " + found.length}
      </p>
      {term ? (
        <ul ref={list} aria-label={t("NavMatches")}>
          {results.map((item) => renderItem(item, reset))}
        </ul>
      ) : (
        children
      )}
    </>
  );
}
