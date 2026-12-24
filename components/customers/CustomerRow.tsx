import { useRef } from "react";
import Link from "next/link";
import { EllipsisVertical, MessageCircle, Pencil, Trash2 } from "lucide-react";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { pageColours, skeletonBar } from "@/components/page-kit/styles";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { buildWhatsAppDeepLink } from "@/lib/whatsappDeepLink";
import {
  chatNumber,
  dealHref,
  dealState,
  isolated,
  moneyText,
  nameOf,
  owedState,
  type Access,
  type Customer,
  type CustomerId,
  type Fact,
} from "./customerView";

export type RowActions = Readonly<{
  open: (id: CustomerId) => void;
  edit: (customer: Customer) => void;
  remove: (customer: Customer) => void;
}>;
type RowShared = Readonly<{ said: Wording; orgId: string; access: Access; actions: RowActions }>;

const ROW = "relative flex items-center gap-1 border-b py-3 [overflow-wrap:anywhere] @min-[640px]:gap-2";
const iconButton =
  "relative z-10 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-(--show-panel) hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)";
const textLink =
  "relative z-10 rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)";

/** Holds the place of a button this row lacks, so the columns line up. */
const Spacer = () => <span aria-hidden className="size-11 shrink-0 @max-[640px]:hidden" />;

/** The first letter stands for the person where there is room for it. */
function Letter({ name }: Readonly<{ name: string }>) {
  return (
    <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-(--show-panel) font-extrabold @max-[520px]:hidden">
      {[...name][0] ?? "؟"}
    </span>
  );
}

/** The name opens the customer, and the whole row is its target. */
function NameButton({ name, onOpen }: Readonly<{ name: string; onOpen: () => void }>) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onOpen}
      className="text-start font-bold after:absolute after:inset-0 after:rounded-lg hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-(--show-accent-text)"
    >
      <bdi>{name}</bdi>
    </button>
  );
}

/** The figure and how much of it is late. What could not be checked is never shown as nothing. */
function Owed({ fact, said }: Readonly<{ fact: Fact | undefined; said: Wording }>) {
  const { t, locale } = said;
  const owed = owedState(fact);
  if (owed.state === "loading") return <span aria-hidden className={cn(skeletonBar, "block h-5 w-24")} />;
  if (owed.state === "unknown") return <p className="font-bold text-(--show-amber-text)">{t("FolkOwedUnknown")}</p>;
  if (owed.state === "none") return <p className="text-muted-foreground">{t("FolkOwesNothing")}</p>;
  const { amount, late, least, currency } = owed;
  return (
    <>
      <p>
        <bdi dir="ltr" className="font-extrabold">{formatMoneyDisplay(amount, currency, locale)}</bdi>{" "}
        <span className="text-sm text-muted-foreground">{t(least ? "FolkOwesLeast" : "FolkOwes")}</span>
      </p>
      {late > 0 ? (
        <p className="text-sm font-bold text-(--show-accent-text)">
          {late >= amount && !least ? t("FolkAllLate") : interpolate(t("FolkPartLate"), { amount: moneyText(late, currency, locale) })}
        </p>
      ) : (
        !least && <p className="text-sm text-muted-foreground">{t("FolkNoneLate")}</p>
      )}
    </>
  );
}

/** Their newest open deal, and that there are others. */
function OpenDeal({ fact, said: { t }, orgId }: Readonly<{ fact: Fact | undefined; said: Wording; orgId: string }>) {
  const shown = dealState(fact);
  if (shown.state === "loading") return <span aria-hidden className={cn(skeletonBar, "block h-5 w-32 max-w-full")} />;
  if (shown.state === "unknown") return <p className="text-(--show-amber-text)">{t("FolkDealUnknown")}</p>;
  if (shown.state === "none") return null;
  const { deal, more } = shown;
  const number = deal.dealNumber === undefined ? null : interpolate(t("FolkDealNumber"), { number: deal.dealNumber });
  return (
    <>
      <p>
        <Link prefetch={false} href={dealHref(orgId, deal)} className={cn(textLink, "font-semibold underline decoration-(--show-pill)")}>
          <span className={cn(deal.vehicle && "sr-only")}>{number ?? t("FolkDeal")}</span>
          {deal.vehicle && <> <bdi>{deal.vehicle}</bdi></>}
        </Link>
        {deal.moreVehicles > 0 && <span className="text-muted-foreground"> {t("FolkDealCars")}</span>}
      </p>
      <p className="text-sm text-muted-foreground">
        {deal.vehicle && number ? `${t("FolkDeal")} · ${number}` : t("FolkDeal")}
        {more && ` ${t("FolkDealMore")}`}
      </p>
    </>
  );
}

function Menu({ customer, name, said: { t }, access, actions }: Omit<RowShared, "orgId"> & Readonly<{ customer: Customer; name: string }>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const chosen = useRef<(() => void) | null>(null);
  if (!access.edit && !access.remove) return null;
  const item = "min-h-11 cursor-pointer gap-3 rounded-lg px-3 text-[0.9375rem]";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger ref={trigger} aria-label={interpolate(t("FolkMenu"), { name: isolated(name) })} className={iconButton}>
        <EllipsisVertical aria-hidden className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className={cn(pageColours, "min-w-44 rounded-xl p-1.5")}
        // The dialog opens once the menu is gone and this button has the keyboard, so closing it leads back here.
        onCloseAutoFocus={(event) => {
          const act = chosen.current;
          if (!act) return;
          chosen.current = null;
          event.preventDefault();
          trigger.current?.focus();
          act();
        }}
      >
        {access.edit && (
          <DropdownMenuItem className={item} onSelect={() => { chosen.current = () => actions.edit(customer); }}>
            <Pencil aria-hidden />
            {t("FolkEdit")}
          </DropdownMenuItem>
        )}
        {access.remove && (
          <DropdownMenuItem className={item} onSelect={() => { chosen.current = () => actions.remove(customer); }}>
            <Trash2 aria-hidden />
            {t("FolkRemove")}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One customer: who, how to reach them, what is open, what they owe. */
export function CustomerRow({ customer, fact, highlighted, said, orgId, access, actions }: RowShared & Readonly<{
  customer: Customer;
  fact: Fact | undefined;
  highlighted?: boolean;
}>) {
  const { t } = said;
  const name = nameOf(customer) || t("UnknownCustomer");
  const shown = { name: isolated(name) };
  const chat = buildWhatsAppDeepLink(chatNumber(customer),interpolate(t("CustomerWhatsAppGreeting"), { name: customer.firstName }));
  return (
    <li id={`row-${customer._id}`} className={cn(ROW, highlighted && "outline-2 outline-offset-2 outline-(--show-amber)")}>
      <Letter name={name} />
      <div className="grid min-w-0 flex-1 items-center gap-x-4 gap-y-1.5 @min-[640px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <NameButton name={name} onOpen={() => actions.open(customer._id)} />
          <p className="text-[0.9375rem]">
            {customer.phone ? (
              <a href={`tel:${customer.phone}`} aria-label={`${interpolate(t("FolkCall"), shown)} ${customer.phone}`} className={cn(textLink, "text-muted-foreground")}>
                <bdi dir="ltr">{customer.phone}</bdi>
              </a>
            ) : (
              <span className="text-(--show-amber-text)">{t("FolkNoPhone")}</span>
            )}
          </p>
        </div>
        <div className="min-w-0 text-[0.9375rem] empty:hidden @min-[640px]:empty:block">
          {access.deals && <OpenDeal fact={fact} said={said} orgId={orgId} />}
        </div>
        <div className="min-w-0 empty:hidden @min-[640px]:empty:block">{access.money && <Owed fact={fact} said={said} />}</div>
      </div>
      {chat ? (
        <a href={chat} target="_blank" rel="noopener noreferrer" aria-label={interpolate(t("FolkWhatsApp"), shown)} className={iconButton}>
          <MessageCircle aria-hidden className="size-5" />
        </a>
      ) : (
        <Spacer />
      )}
      <Menu customer={customer} name={name} said={said} access={access} actions={actions} />
    </li>
  );
}

/** Someone who owes, while or after their own details could not be read. Name and figure come with the totals. */
export function OwingRow({ id, name, amount, currency, failed, said: { t, locale }, access, actions }: Pick<RowShared, "said" | "access" | "actions"> & Readonly<{
  id: CustomerId;
  name: string;
  amount: number;
  currency: string;
  failed?: boolean;
}>) {
  const shown = name.trim() || t("UnknownCustomer");
  return (
    <li id={`row-${id}`} className={ROW}>
      <Letter name={shown} />
      <div className="grid min-w-0 flex-1 items-center gap-x-4 gap-y-1.5 @min-[640px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {failed ? <bdi className="font-bold">{shown}</bdi> : <NameButton name={shown} onOpen={() => actions.open(id)} />}
          {!failed && <span aria-hidden className={cn(skeletonBar, "mt-1 block h-4 w-28")} />}
        </div>
        <div className="min-w-0 text-[0.9375rem]">{failed && <p className="text-(--show-amber-text)">{t("FolkOneFailed")}</p>}</div>
        <p>
          <bdi dir="ltr" className="font-extrabold">{formatMoneyDisplay(amount, currency, locale)}</bdi>{" "}
          <span className="text-sm text-muted-foreground">{t("FolkOwes")}</span>
        </p>
      </div>
      <Spacer />
      {(access.edit || access.remove) && <Spacer />}
    </li>
  );
}
