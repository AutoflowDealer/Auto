/** Each place money is in, as a line that opens to its details, and what they come to. */
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { accountingHref } from "../accountingParts";
import { minorMoney } from "../page/minorMoney";
import { Fact, facts, MinorAmount, MoneyLine } from "../page/MoneyLine";
import { quietAction } from "../page/parts";
import { dayText, type Said } from "../page/said";
import type { Place, Total } from "./cashView";
import type { CashReads } from "./useCashReads";

export type BankName = Readonly<{ id: Id<"bankAccounts">; name: string }>;
type Shared = Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  /** Whether the banks' records were read. */
  accounts: CashReads["accounts"];
  /** Missing for someone who may not change a bank. */
  onTarget?: (bank: BankName) => void;
  onStop?: (bank: BankName) => void;
}>;

/** The server sent a balance in a currency whose decimals we do not know: a dash, never a guess. */
const isUnreadable = ({ amount, bank }: Place) => amount === null && typeof bank?.book?.balanceMinor === "number";

function PlaceAmount({ place, said }: Readonly<{ place: Place; said: Said }>) {
  const { amount } = place;
  if (amount !== null && amount !== "hidden") return <MinorAmount amount={amount} said={said} />;
  if (isUnreadable(place)) return "—";
  return <span className="font-semibold text-muted-foreground">{said.t(amount === null ? "CashPageUnknown" : "CashPageNotShown")}</span>;
}

/** Why the books show no balance for a bank. */
function whyUnknown(book: NonNullable<Place["bank"]>["book"]): string {
  if (!book) return "CashPageWhyUnread";
  return book.status === "BALANCE_HISTORY_INCOMPLETE" ? "CashPageWhyOld" : "CashPageWhyMissing";
}

function BankDetails({ place, bank: { id, book, account }, orgId, said, accounts, onTarget, onStop }: Shared & Readonly<{
  place: Place;
  bank: NonNullable<Place["bank"]>;
}>) {
  const { t } = said;
  const bank = { id, name: place.name };
  const stopped = book?.isDeleted ?? false;
  return (
    <>
      {place.amount === null && !isUnreadable(place) && <p className="font-bold text-(--show-amber-text)">{t(whyUnknown(book))}</p>}
      {stopped && <p>{t("CashPageStoppedNote")}</p>}
      {account && (
        <dl className={facts}>
          <Fact name={t("CashPageStated")}>
            {interpolate(t("CashPageStatedOn"), {
              amount: minorMoney(said, { minor: account.openingBalanceMinor, currency: account.currency }),
              day: dayText(said, account.openingBalanceDate),
            })}
          </Fact>
          {account.accountNumber && <Fact name={t("CashPageNumber")}><bdi dir="ltr">{account.accountNumber}</bdi></Fact>}
          {account.iban && <Fact name={t("CashPageIban")}><bdi dir="ltr">{account.iban}</bdi></Fact>}
          <Fact name={t("CashPageCurrency")}><bdi>{account.currency}</bdi></Fact>
          <Fact name={t("CashPageMatched")}>{t(account.isReconciliationTarget ? "CashPageYes" : "CashPageNo")}</Fact>
        </dl>
      )}
      {!account && !stopped && accounts.state === "loading" && <p className="text-muted-foreground">{t("CashPageDetailsReading")}</p>}
      {!account && !stopped && accounts.state === "failed" && (
        <p className="font-bold text-(--show-amber-text)">{t("CashPageDetailsUnread")}</p>
      )}
      {account && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 empty:hidden">
          {account.isReconciliationTarget && (
            <Link prefetch={false} href={accountingHref(orgId, "match")} className={cn(outlineButton, "px-4")}>
              {t(onTarget ? "CashPageMatch" : "CashPageSeeMatch")}
            </Link>
          )}
          {onTarget && !account.isReconciliationTarget && (
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={`${t("CashPageSetTarget")}: ${place.name}`}
              onClick={() => onTarget(bank)}
              className={cn(outlineButton, "px-4")}
            >
              {t("CashPageSetTarget")}
            </button>
          )}
          {onStop && (
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={`${t("CashPageStop")}: ${place.name}`}
              onClick={() => onStop(bank)}
              className={quietAction}
            >
              {t("CashPageStop")}
            </button>
          )}
        </div>
      )}
    </>
  );
}

const bankState = (said: Said, place: Place, { book, account }: NonNullable<Place["bank"]>) => {
  if (place.amount === null) return { tone: "waiting", words: said.t("CashPageUnsure") } as const;
  if (book?.isDeleted) return { tone: "quiet", words: said.t("CashPageStopped") } as const;
  return account?.isReconciliationTarget ? ({ tone: "quiet", words: said.t("CashPageTarget") } as const) : null;
};
const BOX_TONES: Readonly<Record<string, "done" | "waiting">> = { CashPageBoxToday: "done" };

export function Places({ places, totals, box, ...shared }: Shared & Readonly<{
  places: readonly Place[];
  totals: readonly Total[];
  /** What the count of the box says, a dictionary key, or null when nothing can be said. */
  box: string | null;
}>) {
  const { orgId, said } = shared;
  return (
    <ClosedRows>
      {places.map((place) =>
        place.bank ? (
          <ClosedRow
            key={place.key}
            line={
              <MoneyLine
                name={place.name}
                small={place.bank.account?.bankName && <bdi>{place.bank.account.bankName}</bdi>}
                state={bankState(said, place, place.bank)}
              >
                <PlaceAmount place={place} said={said} />
              </MoneyLine>
            }
          >
            <BankDetails place={place} bank={place.bank} {...shared} />
          </ClosedRow>
        ) : place.key.startsWith("box") ? (
          <Link
            key={place.key}
            prefetch={false}
            href={accountingHref(orgId, "drawer")}
            className="flex min-h-14 items-center gap-3 rounded-lg border-b px-1 py-3 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
          >
            <MoneyLine
              name={place.name}
              small={said.t("CashPageBoxSmall")}
              state={box ? { tone: BOX_TONES[box] ?? "waiting", words: said.t(box) } : null}
            >
              <PlaceAmount place={place} said={said} />
            </MoneyLine>
            <ChevronDown aria-hidden className="size-5 shrink-0 -rotate-90 text-muted-foreground rtl:rotate-90" />
          </Link>
        ) : (
          <div key={place.key} className="flex min-h-14 items-center gap-3 border-b px-1 py-3 pe-9">
            <MoneyLine name={place.name} state={{ tone: "waiting", words: said.t("CashPageUnsure") }}>
              <PlaceAmount place={place} said={said} />
            </MoneyLine>
          </div>
        ),
      )}
      {totals.map(({ key, small, amount }) => (
        <div key={key} data-total={key} className="flex min-h-14 items-center gap-3 px-1 py-3 pe-9">
          <MoneyLine name={said.t("CashPageTotal")} small={small}>
            <span className="text-xl"><MinorAmount amount={amount} said={said} /></span>
          </MoneyLine>
        </div>
      ))}
    </ClosedRows>
  );
}

/** The lines while they are being read. The panel above says so in words. */
export function PlacesReading() {
  return (
    <div aria-hidden className="border-t">
      {["w-1/3", "w-2/5", "w-1/4"].map((width) => (
        <div key={width} className="flex min-h-14 items-center justify-between gap-4 border-b px-1 py-3">
          <div className={cn(skeletonBar, "h-4", width)} />
          <div className={cn(skeletonBar, "h-4 w-24")} />
        </div>
      ))}
    </div>
  );
}
