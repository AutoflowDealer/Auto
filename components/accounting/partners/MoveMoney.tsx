/** Money that a partner puts in or takes out: the figures first, then what they will do, and only then the record. */
import { useState } from "react";
import { useMutation } from "convex/react";
import { NoteField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import { interpolate } from "@/lib/i18n/interpolate";
import { Refusal } from "../page/DateField";
import { minorMoney, type Minor } from "../page/minorMoney";
import type { Said } from "../page/said";
import { parseKnownCurrencyMinor } from "../setup/openingMoneyInput";
import { afterAnswer, edited, NOTHING_KEPT, type Kept } from "./lateAnswer";
import type { MoneyKind } from "./PartnerRows";
import { shareOf, type Partner, type PartnerPages } from "./partnersView";
import { NO_WAY, PlaceFields, placeOf, Review, usePartnerBanks, type Way } from "./PlaceFields";
import { useSending } from "./useSending";

export type MoneyDraft = Kept & Readonly<{ amount: string; way: Way; notes: string }>;
export const NO_MONEY: MoneyDraft = { ...NOTHING_KEPT, amount: "", way: NO_WAY, notes: "" };

const WORDS = {
  CONTRIBUTION: { title: "PartnersPutTitle", effect: "PartnersPutEffect", ok: "PartnersPutDo", done: "PartnersPutDone" },
  DRAW: { title: "PartnersTakeTitle", effect: "PartnersTakeEffect", ok: "PartnersTakeDo", done: "PartnersTakeDone" },
} as const;

/** The share as the newest list has it, or why it cannot be said. */
function shareNow(pages: PartnerPages, id: Partner["_id"]): Minor | "PartnersCannotCheck" | "PartnersGone" {
  if (pages.state !== "ready") return "PartnersCannotCheck";
  const partner = pages.rows.find(({ _id }) => _id === id);
  return (partner && shareOf(partner)) ?? "PartnersGone";
}

export function MoveMoney({ orgId, said, pages, partner, kind, draft, onDraft, command, onClose }: Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  pages: PartnerPages;
  /** As the row was when the window opened. Its share is read again from `pages`. */
  partner: Partner;
  kind: MoneyKind;
  draft: MoneyDraft;
  onDraft: (next: (now: MoneyDraft) => MoneyDraft) => void;
  command: CommandIdentity;
  onClose: () => void;
}>) {
  const { t } = said;
  const recordMovement = useMutation(api.partnerEquity.recordEquityMovement);
  const { currency } = partner;
  const [tried, setTried] = useState(false);
  const [review, setReview] = useState<Readonly<{ share: Minor; revision: number }> | null>(null);
  /** The share that the review was written from. Null while the figures are being typed, and when the draft is another by now. */
  const reviewed = review?.revision === draft.revision ? review.share : null;
  const setReviewed = (from: Minor | null) => setReview(from && { share: from, revision: draft.revision });
  const { refusal, send, hold } = useSending(t);
  const change = (part: Partial<Pick<MoneyDraft, "amount" | "way" | "notes">>) => onDraft((now) => edited(now, part));
  const { banks, retry } = usePartnerBanks(orgId, draft.way, kind);
  const minor = parseKnownCurrencyMinor(draft.amount, currency);
  const place = placeOf(draft.way, kind, banks, t);
  const intent = JSON.stringify([orgId, partner._id, kind, minor, draft.way.method, draft.way.bank, currency]);
  const repeats = draft.lost.includes(intent);
  const share = shareNow(pages, partner._id);
  const words = WORDS[kind];
  const after = (from: Minor, amount: number): Minor => ({ minor: from.minor + (kind === "DRAW" ? -amount : amount), currency: from.currency });

  function amountError(): string | undefined {
    if (minor === null || minor === 0) return t("PartnersNeedAmount");
    if (repeats || typeof share === "string") return undefined;
    if (kind === "DRAW" && minor > share.minor) return interpolate(t("PartnersTooMuch"), { amount: minorMoney(said, share) });
    return Number.isSafeInteger(after(share, minor).minor) ? undefined : t("PartnersNeedAmount");
  }

  /** From the figures to the review. Always false: the window stays open. */
  function toReview(): false {
    setTried(true);
    hold(null);
    // Its answer was lost, so the share may already count it: the server's own replay decides, not this list.
    if (typeof share === "string" && !repeats) return hold(share);
    if (amountError() || place === null) return false;
    setReviewed(typeof share === "string" ? { minor: 0, currency } : share);
    return false;
  }

  async function record(from: Minor): Promise<boolean> {
    const { method } = draft.way;
    if (minor === null || method === null || place === null) {
      setReviewed(null);
      return false;
    }
    if (!repeats) {
      if (typeof share === "string") return hold(share);
      if (share.minor !== from.minor || share.currency !== currency) {
        setReviewed(amountError() || share.currency !== currency ? null : share);
        return hold(share.currency === currency ? "PartnersMoved" : "PartnersGone");
      }
    }
    const notes = draft.notes.trim() || undefined;
    const idempotencyKey = command.for(intent);
    const outcome = await send(
      () => recordMovement({
        idempotencyKey, orgId, partnerId: partner._id, type: kind, amountMinor: minor, paymentMethod: method, bankAccountId: place.bankAccountId, notes,
      }),
      words.done,
    );
    // A repeat was reviewed without its share, so once it is refused the review is written again.
    if (outcome === "refused" && repeats) setReviewed(null);
    onDraft(afterAnswer({ command, intent, key: idempotencyKey, outcome, revision: draft.revision }, NO_MONEY));
    return outcome === "done";
  }

  const name = `\u2068${partner.partnerName || t("PartnersUnknown")}\u2069`;
  return (
    <WorkDialog
      title={interpolate(t(words.title), { name })}
      ok={t(reviewed ? words.ok : "PartnersReview")}
      onSubmit={async () => (reviewed ? record(reviewed) : toReview())}
      onClose={onClose}
    >
      {reviewed && minor !== null && place ? (
        <Review
          said={said}
          onChange={() => {
            setReviewed(null);
            hold(null);
          }}
        >
          {repeats ? (
            <>
              <p>{minorMoney(said, { minor, currency })} · <bdi>{place.name}</bdi></p>
              <p role="alert">{t("PartnersLostAnswer")}</p>
            </>
          ) : (
            <>
              <p>
                {interpolate(t(words.effect), {
                  amount: minorMoney(said, { minor, currency }),
                  place: `\u2068${place.name}\u2069`,
                  share: minorMoney(said, after(reviewed, minor)),
                })}
              </p>
              <p>{t("PartnersNoUndo")}</p>
            </>
          )}
          {draft.lost.some((one) => one !== intent) && <p className="text-(--show-amber-text)">{t("PartnersLostBefore")}</p>}
        </Review>
      ) : (
        <>
          <TextField
            wide
            inputMode="decimal"
            label={t("PartnersHowMuch")}
            error={tried ? amountError() : undefined}
            value={draft.amount}
            onChange={(amount) => change({ amount })}
          />
          <PlaceFields
            way={draft.way}
            onWay={(way) => change({ way })}
            kind={kind}
            currency={currency}
            banks={banks}
            onRetry={retry}
            tried={tried}
            said={said}
          />
          <NoteField optional label={t("PartnersNotes")} value={draft.notes} onChange={(notes) => change({ notes })} />
        </>
      )}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}
