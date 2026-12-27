"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { TextField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { AnswerDialog, DialogNote, type PreparedAnswer } from "./AnswerDialog";
import { carWords, type MarketRow, type TradeRow } from "./marketRows";
import { blockOf } from "./refusals";
import { readAmount } from "./replyForm";
import { jod, kilometres, nameOf } from "./rowWords";

/** What we offer for a car somebody wants to trade in. The server takes one offer, and it cannot be changed. */
export function OfferDialog({ orgId, opened, live, otherCurrency, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** The row as it was when the dialog opened, and as it is now: null when the list does not have it. */
  opened: TradeRow;
  live: MarketRow | null;
  /** The dealership's currency, when it is not the market's. */
  otherCurrency: string | null;
  onClose: () => void;
}>) {
  const { t, locale } = useLanguage();
  const makeOffer = useMutation(api.marketplaceTradeIns.makeOffer);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const name = nameOf(opened, t);
  function submitOffer(offerAmountJod: number) {
    return makeOffer({ orgId, tradeInRequestId: opened.tradeIn._id, offerAmountJod });
  }

  function prepare(): PreparedAnswer | null {
    const amount = readAmount(typed, t);
    setProblem(amount.problem);
    if (amount.value === undefined) return null;
    const offerAmountJod = amount.value;
    return {
      review: [[t("SoukOfferAmount"), jod(offerAmountJod, locale)]],
      send: () => submitOffer(offerAmountJod),
    };
  }
  return (
    <AnswerDialog
      title={t("SoukOfferTitle")}
      about={[[t("SoukOwner"), name], [t("SoukCar"), carWords(opened, t)], [t("SoukMileage"), kilometres(opened.tradeIn.currentMileage, t)]]}
      note={t("SoukOfferNote")}
      ok={t("SoukSendOffer")}
      block={blockOf(opened, live)}
      prepare={prepare}
      needsReview
      done={interpolate(t("SoukOffered"), { name })}
      onClose={onClose}
    >
      {otherCurrency && <DialogNote>{interpolate(t("SoukOnlyJod"), { currency: otherCurrency })}</DialogNote>}
      <TextField wide label={t("SoukOfferAmount")} inputMode="decimal" value={typed} onChange={setTyped} error={problem} />
    </AnswerDialog>
  );
}
