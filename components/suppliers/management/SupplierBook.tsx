import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { loadErrorMessage, QueryErrorBoundary } from "./shared";
import { AccountMark, SupplierListRow } from "./SupplierListRow";
import { lateUnclear, matching, type MoneyFilter } from "./supplierMoney";
import type { Balances } from "./useSupplierBalances";

type OrgId = Id<"organizations">;
type Named = FunctionReturnType<typeof api.suppliers.listForManagement>["page"][number];
type NameFilter = "ACTIVE" | "INACTIVE" | "ALL";
export type BookFilter = NameFilter | MoneyFilter;
type Shared = Readonly<{ said: Wording; orgId: OrgId; balances: Balances }>;

const PAGE_SIZE = 25;
const SEARCH_WAIT_MS = 250;
const SEARCH_LETTERS = 200;
const SEARCH_ID = "suppliers-search";
const isMoney = (filter: BookFilter): filter is MoneyFilter => filter === "OWE" || filter === "LATE" || filter === "OWED";

const NAME_BUTTONS = { ACTIVE: "SuppliersFilterActive", INACTIVE: "SuppliersFilterInactive", ALL: "SuppliersFilterAll" };
const MONEY_BUTTONS = { OWE: "SupOnlyOwe", LATE: "SupOnlyLate", OWED: "SupOnlyOwed" };
const NONE_AT_ALL = { OWE: "SupNoneOwe", LATE: "SupNoneLate", OWED: "SupNoneOwed" };
const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";

function Bones({ label }: Readonly<{ label: string }>) {
  return (
    <div>
      <output className="sr-only">{label}</output>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} aria-hidden className="flex items-center gap-6 border-b py-5">
          <div className="flex-1 space-y-2">
            <div className={cn(skeletonBar, "h-5 w-1/2")} />
            <div className={cn(skeletonBar, "h-4 w-1/3")} />
          </div>
          <div className={cn(skeletonBar, "h-5 w-24")} />
        </div>
      ))}
    </div>
  );
}

const Empty = ({ children }: Readonly<{ children: ReactNode }>) => <div className={cn(panel, "mt-4 px-[18px] py-[22px]")}>{children}</div>;

function About({ row, said: { t } }: Readonly<{ row: Named; said: Wording }>) {
  return (
    <>
      {row.legalName && <p><bdi>{row.legalName}</bdi></p>}
      {row.taxId && (
        <p>
          {t("SuppliersColTaxId")} <bdi dir="ltr">{row.taxJurisdiction ? `${row.taxJurisdiction} · ${row.taxId}` : row.taxId}</bdi>
        </p>
      )}
      {row.sharedLegalIdentityOf && <p>{t("SuppliersSharedIdentity")}</p>}
    </>
  );
}

/** Suppliers by name: a page of the register, or what a search found. */
function ByName({ said, orgId, balances, filter, search, onAdd }: Shared & Readonly<{ filter: NameFilter; search: string; onAdd?: () => void }>) {
  const { t } = said;
  const searching = search !== "";
  const status = filter === "ALL" ? undefined : filter;
  const paged = usePaginatedQuery(
    api.suppliers.listForManagement,
    searching ? "skip" : { orgId, ...(status ? { status } : {}) },
    { initialNumItems: PAGE_SIZE },
  );
  const found = useQuery(api.suppliers.searchForManagement, searching ? { orgId, query: search, ...(status ? { status } : {}) } : "skip");
  const loading = searching ? found === undefined : paged.status === "LoadingFirstPage";
  const rows: readonly Named[] = (searching ? found?.rows : paged.results) ?? [];
  const cut = searching && found?.truncated === true;

  if (loading) return <Bones label={t("SuppliersLoading")} />;
  if (rows.length === 0) {
    if (cut) return <Empty><p role="status">{t("SuppliersSearchTruncatedNoMatch")}</p></Empty>;
    if (searching || filter !== "ALL") return <Empty><p>{t("SuppliersNoMatch")}</p></Empty>;
    return (
      <Empty>
        <p className="text-lg font-extrabold">{t("SuppliersEmptyTitle")}</p>
        <p className="text-muted-foreground">{t(onAdd ? "SuppliersEmptyBody" : "SuppliersEmptyBodyReadOnly")}</p>
        {onAdd && <button type="button" onClick={onAdd} className={cn(mainButton, "mt-4")}>{t("SuppliersAdd")}</button>}
      </Empty>
    );
  }
  return (
    <>
      {cut && <p role="status" className="pt-3 text-muted-foreground">{interpolate(t("SuppliersSearchTruncated"), { count: rows.length })}</p>}
      <ul>
        {rows.map((row) => (
          <SupplierListRow
            key={row._id}
            said={said}
            orgId={orgId}
            supplierId={row._id}
            name={row.displayName}
            stopped={row.status === "INACTIVE"}
            about={<About row={row} said={said} />}
          >
            <AccountMark said={said} balances={balances} supplierId={row._id} />
          </SupplierListRow>
        ))}
      </ul>
      {!searching && paged.status === "CanLoadMore" && (
        <button type="button" onClick={() => paged.loadMore(PAGE_SIZE)} className={cn(outlineButton, "mt-4")}>{t("SuppliersLoadMore")}</button>
      )}
      {!searching && paged.status === "LoadingMore" && <p role="status" className="pt-4 text-muted-foreground">{t("SuppliersLoading")}</p>}
    </>
  );
}

/** Suppliers by what is owed, among the accounts that were read. */
function ByMoney({ said, orgId, balances, filter }: Shared & Readonly<{ filter: MoneyFilter }>) {
  const { t } = said;
  if (balances.state !== "open") return balances.state === "waiting" ? <Bones label={t("SupChecking")} /> : <Empty><p>{t("SupCouldNot")}</p></Empty>;
  const { rows, checking, everything } = balances.accounts;
  const shown = matching(rows, filter);
  const unclear = filter === "LATE" && lateUnclear(rows);
  return (
    <>
      {shown.length > 0 && (
        <ul>
          {shown.map((row) => (
            <SupplierListRow key={row.supplierId} said={said} orgId={orgId} supplierId={row.supplierId} name={row.supplier}>
              <AccountMark said={said} balances={balances} supplierId={row.supplierId} />
            </SupplierListRow>
          ))}
        </ul>
      )}
      {checking && <Bones label={t("SupChecking")} />}
      {unclear && <p className="pt-4 text-muted-foreground">{t("SupLateDisputed")}</p>}
      {!checking && shown.length === 0 && !unclear && (
        <Empty>
          <p>{t(everything ? NONE_AT_ALL[filter] : "SupNoneHere")}</p>
          <p className="text-muted-foreground">{t("SuppliersStmtScopeNote")}</p>
        </Empty>
      )}
    </>
  );
}

/** The suppliers, found by name or by what is owed. `onAdd` is there only for someone who may add one. */
export function SupplierBook({ said, orgId, balances, startOn, onAdd }: Shared & Readonly<{ startOn: BookFilter; onAdd?: () => void }>) {
  const { t } = said;
  const [picked, setPicked] = useState<BookFilter>(startOn);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [attempt, setAttempt] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const money = balances.state !== "withheld" && balances.state !== "plan";
  const filter = isMoney(picked) && !money ? "ACTIVE" : picked;
  function type(text: string) {
    setTyped(text);
    // A name is looked for among all suppliers, not only the accounts that were read.
    if (text.trim() !== "" && isMoney(filter)) setPicked("ALL");
  }
  function pick(next: BookFilter) {
    setPicked(next);
    if (isMoney(next)) {
      setTyped("");
      setSearch("");
    }
  }
  const button = (one: BookFilter, label: string) => (
    <button key={one} type="button" aria-pressed={filter === one} onClick={() => pick(one)} className={cn(outlineButton, pressed, "px-3 @min-[640px]:px-4")}>
      {t(label)}
    </button>
  );

  return (
    <section aria-label={t("Suppliers")}>
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          ref={field}
          id={SEARCH_ID}
          type="search"
          aria-label={t("SuppliersSearchLabel")}
          aria-describedby={`${SEARCH_ID}-hint`}
          placeholder={t("SuppliersSearchPlaceholder")}
          // "auto" reads an empty field as left to right and puts the Arabic hint on the wrong side.
          dir={typed ? "auto" : undefined}
          autoComplete="off"
          maxLength={SEARCH_LETTERS}
          value={typed}
          onChange={(event) => type(event.target.value)}
          className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[370px]"
        />
        {typed && (
          <button type="button" onClick={() => { type(""); field.current?.focus(); }} className={cn(outlineButton, "px-3 @min-[640px]:px-4")}>
            {t("FolkClear")}
          </button>
        )}
        <div role="group" aria-label={t("SuppliersFilterLabel")} className="flex flex-wrap gap-2">
          {button("ACTIVE", NAME_BUTTONS.ACTIVE)}
          {money && (["OWE", "LATE", "OWED"] as const).map((one) => button(one, MONEY_BUTTONS[one]))}
          {button("INACTIVE", NAME_BUTTONS.INACTIVE)}
          {button("ALL", NAME_BUTTONS.ALL)}
        </div>
      </div>
      <p id={`${SEARCH_ID}-hint`} className={typed ? "mt-2 text-[0.9375rem] text-muted-foreground" : "sr-only"}>{t("SuppliersSearchHint")}</p>
      <div className="mt-3">
        {isMoney(filter) ? (
          <ByMoney said={said} orgId={orgId} balances={balances} filter={filter} />
        ) : (
          <QueryErrorBoundary
            key={`${filter}:${search}:${attempt}`}
            render={(error) => (
              <div role="alert" className={cn(panel, "mt-4 px-[18px] py-[22px]")}>
                <p className="font-bold">{loadErrorMessage(error, t)}</p>
                <button type="button" onClick={() => setAttempt(attempt + 1)} className={cn(outlineButton, "mt-3")}>{t("SuppliersReload")}</button>
              </div>
            )}
          >
            <ByName said={said} orgId={orgId} balances={balances} filter={filter} search={search} onAdd={onAdd} />
          </QueryErrorBoundary>
        )}
      </div>
    </section>
  );
}
