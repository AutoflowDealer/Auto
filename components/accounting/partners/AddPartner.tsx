/** A new partner, with or without money on the first day. */
import { useState } from "react";
import { useMutation } from "convex/react";
import { ChoiceField, NoteField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Read } from "../front/useAccountingReads";
import { Refusal } from "../page/DateField";
import { minorMoney } from "../page/minorMoney";
import type { Said } from "../page/said";
import { useOwnCurrency } from "../page/useOwnCurrency";
import { useTypedAmount, type TypedAmount } from "../page/useTypedAmount";
import { parseKnownCurrencyMinor } from "../setup/openingMoneyInput";
import { begin, edited, lostAnother, NOTHING_KEPT, repeatsLost, stillTrue, toldNow, type Kept, type LostKeys, type Told } from "./lateAnswer";
import { NO_WAY, PlaceFields, placeOf, Review, usePartnerBanks, type Way } from "./PlaceFields";
import { useSending } from "./useSending";

type Typed = Readonly<{
  name: string;
  /** Whether money comes with the partner. Null until it is answered. */
  now: "YES" | "NO" | null;
  amount: TypedAmount;
  way: Way;
  notes: string;
}>;
type NewPartner = Kept & Typed;
export const NO_PARTNER: NewPartner = { ...NOTHING_KEPT, name: "", now: null, amount: { text: "" }, way: NO_WAY, notes: "" };

type Props = Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  draft: NewPartner;
  onDraft: (next: (before: NewPartner) => NewPartner) => void;
  command: CommandIdentity;
  lostKeys: LostKeys;
  onClose: () => void;
}>;

/** Reads the currency while this window is open only. */
export const AddPartner = (props: Props) => <AddPartnerIn {...props} own={useOwnCurrency(props.orgId)} />;

function AddPartnerIn({ orgId, said, draft, onDraft, command, lostKeys, onClose, own }: Props & Readonly<{ own: Read<string> }>) {
  const { t } = said;
  const addPartner = useMutation(api.partnerEquity.add);
  const [tried, setTried] = useState(false);
  /** The command that the review was written for. */
  const [reviewed, setReviewed] = useState<Told | null>(null);
  const { refusal, send, hold } = useSending(t);
  const currency = own.state === "ready" ? own.data : null;
  function change(part: Partial<Typed>) {
    setReviewed(null);
    onDraft((before) => edited(before, part));
  }
  const { write, stands, changed } = useTypedAmount(t, draft.amount, (amount) => change({ amount }), currency);
  const paying = draft.now === "YES";
  const { banks, retry } = usePartnerBanks(orgId, paying ? draft.way : NO_WAY, "CONTRIBUTION");
  const partnerName = draft.name.trim();
  const minor = currency === null ? null : parseKnownCurrencyMinor(draft.amount.text, currency);
  const place = placeOf(draft.way, "CONTRIBUTION", banks, t);
  const money = paying && currency !== null && minor !== null && minor > 0 && draft.way.method !== null && place !== null
    ? { minor, currency, method: draft.way.method, place }
    : null;
  const complete = partnerName !== "" && draft.now !== null && (!paying || money !== null);
  const intent = JSON.stringify([orgId, partnerName, money && [money.minor, money.method, money.place.bankAccountId ?? null, money.currency]]);
  const repeats = repeatsLost(draft, intent);
  const reviewing = reviewed !== null && stillTrue(reviewed, draft, command, intent);

  async function submit(): Promise<boolean> {
    setTried(true);
    hold(null);
    const amountStands = !paying || stands();
    if (!complete || !amountStands) {
      setReviewed(null);
      return false;
    }
    if (!reviewing) {
      setReviewed(toldNow(draft, command, intent));
      return false;
    }
    const idempotencyKey = command.for(intent);
    const answered = begin({ command, lostKeys, intent, key: idempotencyKey, told: reviewed, onDraft }, NO_PARTNER);
    if (!answered) {
      setReviewed(null);
      return false;
    }
    const outcome = answered(await send(
      () => addPartner({
        idempotencyKey, orgId, partnerName, notes: draft.notes.trim() || undefined, openingContributionMinor: money?.minor,
        paymentMethod: money?.method, bankAccountId: money?.place.bankAccountId,
      }),
      "PartnersAddDone",
    ));
    if (outcome === "lost") setReviewed({ key: idempotencyKey, repeats: true });
    return outcome === "done";
  }

  const name = `\u2068${partnerName}\u2069`;
  return (
    <WorkDialog title={t("PartnersAdd")} ok={t(reviewing ? "PartnersAddDo" : "PartnersReview")} onSubmit={submit} onClose={onClose}>
      {reviewing && complete ? (
        <Review
          said={said}
          onChange={() => {
            setReviewed(null);
            hold(null);
          }}
        >
          {money ? (
            <p>{interpolate(t("PartnersAddEffect"), { amount: minorMoney(said, money), place: `\u2068${money.place.name}\u2069`, name })}</p>
          ) : (
            <p>{interpolate(t("PartnersAddEmpty"), { name })}</p>
          )}
          {!repeats && <p>{t(money ? "PartnersNoUndo" : "PartnersAddNoUndo")}</p>}
          {repeats && <p role="alert">{t("PartnersLostAnswer")}</p>}
          {lostAnother(draft, intent) && <p className="text-(--show-amber-text)">{t("PartnersLostBefore")}</p>}
        </Review>
      ) : (
        <>
          <TextField
            wide
            label={t("PartnersName")}
            value={draft.name}
            onChange={(typed) => change({ name: typed })}
            error={tried && partnerName === "" ? t("PartnersNeedName") : undefined}
          />
          <ChoiceField
            wide
            label={t("PartnersAskNow")}
            value={draft.now}
            onChange={(now) => change({ now })}
            options={[["YES", t("PartnersYes")], ["NO", t("PartnersNo")]] as const}
            error={tried && draft.now === null ? t("PartnersNeedAnswer") : undefined}
          />
          {paying && own.state === "loading" && <p role="status" className="font-bold text-(--show-amber-text) sm:col-span-full">{t("BoxReadsCurrency")}</p>}
          {paying && (own.state === "failed" || own.state === "off") && <Refusal>{t("PartnersNoCurrency")}</Refusal>}
          {paying && currency !== null && (
            <>
              <TextField
                wide
                inputMode="decimal"
                label={t("PartnersHowMuch")}
                value={draft.amount.text}
                onChange={write}
                error={tried && !minor ? t("PartnersNeedAmount") : undefined}
              />
              <PlaceFields
                way={draft.way}
                onWay={(way) => change({ way })}
                kind="CONTRIBUTION"
                currency={currency}
                banks={banks}
                onRetry={retry}
                tried={tried}
                said={said}
              />
            </>
          )}
          <NoteField optional label={t("PartnersNotes")} value={draft.notes} onChange={(notes) => change({ notes })} />
        </>
      )}
      <Refusal>{(paying ? changed : null) ?? refusal}</Refusal>
    </WorkDialog>
  );
}
