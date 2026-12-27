"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { dataOf, type Read } from "@/components/leads/useLeadReads";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ChoiceField, NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { AnswerDialog, DialogNote, type PreparedAnswer } from "./AnswerDialog";
import { carOf, carWords, type BuyerRow, type MarketRow } from "./marketRows";
import type { Stop } from "./marketStop";
import { blockOf } from "./refusals";
import { asksForCar, readReply, type ReplyDraft, type ReplyKind, type ReplyProblems, type ReplyWords } from "./replyForm";
import { jod, nameOf } from "./rowWords";
import { useCarsForSale, type CarPage } from "./useMarketReads";

const KINDS = ["HAVE_MATCH", "HAVE_SIMILAR", "CAN_SOURCE", "NOT_AVAILABLE"] as const satisfies readonly ReplyKind[];
type Car = CarPage["page"][number];
type CarOption = readonly [id: string, name: string];

/** The four answers to a buyer. Naming one of our cars is only for someone who may see the cars. */
export function ReplyDialog({ orgId, opened, live, startAs, seesCars, otherCurrency, paused, showOptions, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** The row as it was when the dialog opened, and as it is now: null when the list does not have it. */
  opened: BuyerRow;
  live: MarketRow | null;
  startAs?: ReplyKind;
  seesCars: boolean;
  /** The dealership's currency, when it is not the market's. */
  otherCurrency: string | null;
  paused: Stop | null;
  showOptions: () => void;
  onClose: () => void;
}>) {
  const { t, locale } = useLanguage();
  const respond = useMutation(api.marketplaceResponses.respond);
  const cars = useCarsForSale(orgId, seesCars);
  const stock = dataOf(cars)?.page;
  const [typed, setTyped] = useState<ReplyDraft>({
    kind: startAs ?? "HAVE_MATCH", carId: "", price: "", lowest: "", highest: "", days: "", note: "",
  });
  const [problems, setProblems] = useState<ReplyProblems>({});
  const options = carOptions(stock ?? [], carOf(opened));
  /** The chosen car as the list named it, to go on showing it while the list cannot be read. */
  const [chosen, setChosen] = useState<CarOption | null>(null);
  // A change of access invalidates the car choice, but must not reset a pending send.
  if (!seesCars && (chosen || typed.carId)) {
    setChosen(null);
    setTyped({ ...typed, carId: "", kind: typed.kind === "HAVE_MATCH" ? "HAVE_SIMILAR" : typed.kind });
    setProblems({});
  }
  const change = (part: Partial<ReplyDraft>) => setTyped((now) => ({ ...now, ...part }));
  const kinds = KINDS.filter((kind) => seesCars || kind !== "HAVE_MATCH");
  const kind = kinds.find((one) => one === typed.kind) ?? "HAVE_SIMILAR";
  const passes = kind === "NOT_AVAILABLE";
  const name = nameOf(opened, t);

  function prepare(): PreparedAnswer | null {
    const read = readReply({ ...typed, kind }, { ids: stock?.map(({ _id }) => _id) ?? null, seen: seesCars }, t);
    if ("problems" in read) {
      setProblems(read.problems);
      // The list already shows no car for one that is gone; the choice behind it goes with it.
      // Without a list the choice stays, and the list is asked for again.
      if (stock && read.problems.carId) change({ carId: "" });
      if (cars.state === "failed" && read.problems.carId) cars.retry();
      return null;
    }
    setProblems({});
    const { vehicleId, offerPriceJod, sourcingRange: range, note } = read.send;
    const review: [string, string][] = [[t("SoukSay"), t(`SoukKind_${kind}`)]];
    const car = options.find(([id]) => id === vehicleId);
    if (car) review.push([t("SoukWhichCar"), car[1]]);
    if (offerPriceJod !== undefined) review.push([t("SoukPrice"), jod(offerPriceJod, locale)]);
    if (range) review.push(
      [t("SoukLowest"), jod(range.minJod, locale)],
      [t("SoukHighest"), jod(range.maxJod, locale)],
      [t("SoukDays"), String(range.etaDays)],
    );
    if (note) review.push([t("SoukWord"), note]);
    return { review, send: () => submitReply(read.send) };
  }

  function submitReply({ vehicleId, offerPriceJod, sourcingRange: range, note }: ReplyWords) {
    return respond({
      orgId,
      requestId: opened.request.requestId,
      kind,
      vehicleId,
      offerPriceJod,
      // Written out, so the contract check can see which keys are sent.
      sourcingRange: range ? { minJod: range.minJod, maxJod: range.maxJod, etaDays: range.etaDays } : undefined,
      note,
    });
  }

  return (
    <AnswerDialog
      reviewScope={seesCars}
      title={t("SoukReplyTitle")}
      about={[[t("SoukBuyer"), name], [t("SoukWants"), carWords(opened, t)], [t("SoukPay"), t(`SoukPay_${opened.request.paymentType}`)]]}
      note={t(passes ? "SoukPassNote" : "SoukReplyNote")}
      ok={t(passes ? "SoukSavePass" : "SoukSend")}
      block={blockOf(opened, live)}
      advisory={paused && paused !== "off" ? { text: t(`SoukStop_${paused}`), showOptions } : undefined}
      prepare={prepare}
      needsReview={!passes}
      done={interpolate(t(passes ? "SoukPassed" : "SoukReplied"), { name })}
      onClose={onClose}
    >
      <ChoiceField
        wide
        label={t("SoukSay")}
        value={kind}
        onChange={(next) => {
          setProblems({});
          change({ kind: next });
        }}
        options={kinds.map((one) => [one, t(`SoukKind_${one}`)] as const)}
      />
      {!passes && otherCurrency && <DialogNote>{interpolate(t("SoukOnlyJod"), { currency: otherCurrency })}</DialogNote>}
      {asksForCar(kind) && seesCars && (
        <SelectField
          wide
          optional={kind !== "HAVE_MATCH"}
          label={t("SoukWhichCar")}
          hint={carsHint(cars, t)}
          // Once the list is back, "could not be read" is over.
          error={stock && problems.carId === t("SoukCarsUnread") ? undefined : problems.carId}
          value={typed.carId}
          onChange={(carId) => {
            change({ carId });
            setChosen(options.find(([id]) => id === carId) ?? null);
            setProblems((now) => ({ ...now, carId: undefined }));
          }}
          options={[["", t(kind === "HAVE_MATCH" ? "SoukCarChoose" : "SoukCarNone")], ...(stock || !chosen ? options : [chosen])]}
        />
      )}
      {asksForCar(kind) && (
        <TextField wide optional label={t("SoukPrice")} inputMode="decimal" value={typed.price} onChange={(price) => change({ price })} error={problems.price} />
      )}
      {kind === "CAN_SOURCE" && (
        <>
          <TextField label={t("SoukLowest")} inputMode="decimal" value={typed.lowest} onChange={(lowest) => change({ lowest })} error={problems.lowest} />
          <TextField label={t("SoukHighest")} inputMode="decimal" value={typed.highest} onChange={(highest) => change({ highest })} error={problems.highest} />
          <TextField wide label={t("SoukDays")} inputMode="numeric" value={typed.days} onChange={(days) => change({ days })} error={problems.days} />
        </>
      )}
      <NoteField optional label={t(passes ? "SoukOwnNote" : "SoukWord")} value={typed.note} onChange={(note) => change({ note })} error={problems.note} />
    </AnswerDialog>
  );
}

/** What the list of cars does not say by itself: it is being read, it failed, or it is not all of them. */
function carsHint(cars: Read<CarPage>, t: Wording["t"]): string | undefined {
  if (cars.state === "loading") return t("SoukCarsWait");
  if (cars.state === "failed") return t("SoukCarsFailed");
  if (cars.data.page.length === 0) return t("SoukCarsEmpty");
  return cars.data.isDone ? undefined : t("SoukCarsFirst");
}

const LAST_OF_VIN = 6;

/** The cars like the wanted one first. Two that would read the same also show their colour and the end of their number. */
function carOptions(cars: readonly Car[], wanted: { make: string; model: string }): CarOption[] {
  const same = (one: string | undefined, other: string) => Boolean(other) && one?.trim().toLowerCase() === other.toLowerCase();
  const likeness = ({ make, model }: Car) => (same(make, wanted.make) ? 1 + Number(same(model, wanted.model)) : 0);
  const title = ({ year, make, model }: Car) => [year, make, model].filter(Boolean).join(" ");
  const titles = cars.map(title);
  return [...cars]
    .sort((a, b) => likeness(b) - likeness(a))
    .map((car) => {
      const name = title(car);
      const twins = titles.filter((other) => other === name).length > 1;
      return [car._id, twins ? [name, car.color, car.vin?.slice(-LAST_OF_VIN)].filter(Boolean).join(" · ") : name] as const;
    });
}
