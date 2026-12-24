import { dealHref, type Customer } from "@/components/customers/customerView";
import { showroomLinks } from "@/components/dashboard/showroom/links";
import { counted } from "@/components/dashboard/showroom/wording";
import { money } from "@/components/vehicles/list/lotWords";
import type { LotSaid } from "@/components/vehicles/list/useLotReads";
import { ready } from "@/components/vehicles/page/carPage";
import { depositMoney, heldOf, type CustomerWindow, type PageAccess } from "./customerPageView";
import type { CustomerFacts, CustomerParts } from "./useCustomerReads";

/** The one thing to do. A page of the system, a window of this page, a row of it, or the read to try again. */
export type NowAction =
  | Readonly<{ words: string; href: string }>
  | Readonly<{ words: string; window: CustomerWindow }>
  | Readonly<{ words: string; act: "showDeposits" }>
  | Readonly<{ words: string; retry: () => void }>;

export type Now = Readonly<{
  turn: string;
  calm?: boolean;
  sentence: string;
  values?: Record<string, string>;
  note?: string;
  action?: NowAction;
}>;

type Asked = Readonly<{ orgId: string; access: PageAccess; said: LotSaid; customer: Customer; parts: CustomerParts }>;

function owedNow({ orgId, said }: Asked, { owed, currency }: CustomerFacts, late: boolean): Now | null {
  if (!owed || owed.amount <= 0 || late !== owed.late > 0) return null;
  const { t } = said;
  const inCurrency = { ...said, currency };
  return {
    turn: t(late ? "OneFolkTurnMoney" : "OneFolkTurnNoneLate"),
    calm: !late,
    sentence: t(!late ? "OneFolkNoneLate" : owed.late >= owed.amount ? "OneFolkAllLate" : "OneFolkPartLate"),
    values: { amount: money(inCurrency, owed.amount), late: money(inCurrency, owed.late) },
    action: { words: t("OneFolkOpenMoney"), href: showroomLinks.receivables(orgId) },
  };
}

const unread = ({ t }: LotSaid, sentence: string, retry?: () => void): Now => ({
  turn: t("OneFolkTurnUnread"),
  sentence: t(sentence),
  action: retry && { words: t("WorkRetry"), retry },
});

function refundNow({ said, access, parts }: Asked): Now | null {
  const relations = access.deals && ready(parts.relations);
  const started = relations && heldOf(relations).find((deposit) => deposit.openingRefundReserved);
  if (!started) return null;
  const { t } = said;
  return {
    turn: t(access.refund ? "OneFolkTurnRefundYou" : "OneFolkTurnRefund"),
    sentence: t("OneFolkRefund"),
    values: { amount: depositMoney(said, started) },
    action: access.refund ? { words: t("OneFolkRefundDo"), window: { kind: "refund", depositId: started._id } } : { words: t("OneFolkHeldShow"), act: "showDeposits" },
  };
}

function dealNow({ orgId, said }: Asked, deals: NonNullable<CustomerFacts["deals"]>): Now | null {
  const { t } = said;
  const open = deals.rows.filter((deal) => deal.open);
  if (open.length === 0) return deals.complete ? null : unread(said, "OneFolkDealsPartUnread");
  const [deal] = open;
  // How many there are is said only when all of them were read.
  const many = open.length > 1 && deals.complete;
  return {
    turn: t("OneFolkTurnDeal"),
    sentence: many ? counted(said, "OneFolkDeals", open.length) : t(deal.vehicle ? "OneFolkDeal" : "OneFolkDealNoCar"),
    values: { car: deal.vehicle ?? "" },
    note: t("OneFolkDealInside"),
    action: { words: t("OneFolkDealOpen"), href: dealHref(orgId, deal) },
  };
}

function heldNow({ said, access, parts }: Asked): Now | null {
  const relations = access.deals && ready(parts.relations);
  if (!relations) return null;
  const held = heldOf(relations);
  // The deposits left out of a cut list may be held too.
  const cut = relations.depositsTruncated;
  if (held.length === 0) return cut ? unread(said, "OneFolkDepositsPartUnread") : null;
  const { t } = said;
  return {
    turn: t("OneFolkTurnHeld"),
    sentence: counted(said, "OneFolkHeld", held.length),
    values: { amount: depositMoney(said, held[0]) },
    note: cut ? t("OneFolkMaybeMore") : undefined,
    action: { words: t("OneFolkHeldShow"), act: "showDeposits" },
  };
}

function calmNow({ orgId, said, access, customer }: Asked): Now {
  const { t } = said;
  const calm = access.money && access.deals ? "OneFolkCalmAll" : access.money ? "OneFolkCalmMoney" : access.deals ? "OneFolkCalmDeals" : "OneFolkCalmContact";
  const at = (page: string) => `/${orgId}/${page}?customerId=${customer._id}`;
  return {
    turn: t("OneFolkTurnCalm"),
    calm: true,
    sentence: t(calm),
    action: access.addQuote
      ? { words: t("OneFolkQuote"), href: at("sales") }
      : access.addLead
        ? { words: t("OneFolkLead"), href: at("leads") }
        : undefined,
  };
}

/**
 * What the top of the page says, the most pressing first, or null while a read it depends on has not answered. Nothing
 * here is worked out: each amount and each state is one the server gave. Nothing is called clear over a read that failed
 * or is not whole. Someone who may not see money or deals gets no sign that there is anything of the kind.
 */
export function customerNow(asked: Asked): Now | null {
  const { access, customer, parts, said } = asked;
  const { t } = said;
  if (parts.facts.state === "failed") return unread(said, access.money ? "OneFolkMoneyUnread" : "OneFolkDealsUnread", parts.facts.retry);
  if (parts.facts.state === "loading") return null;
  const facts = ready(parts.facts);
  if (facts?.owed?.complete === false) return unread(said, "OneFolkMoneyPartUnread");
  const late = facts && owedNow(asked, facts, true);
  if (late) return late;
  if (access.deals && parts.relations.state === "failed") return unread(said, "OneFolkRestUnread", parts.relations.retry);
  if (access.deals && parts.relations.state === "loading") return null;
  return (
    refundNow(asked) ??
    (facts?.deals ? dealNow(asked, facts.deals) : null) ??
    (facts && owedNow(asked, facts, false)) ??
    heldNow(asked) ??
    (customer.phone
      ? null
      : {
          turn: t("OneFolkTurnPhone"),
          sentence: t("OneFolkPhone"),
          action: access.edit ? { words: t("OneFolkPhoneAdd"), window: { kind: "edit" as const } } : undefined,
        }) ??
    calmNow(asked)
  );
}
