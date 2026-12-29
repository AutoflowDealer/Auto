/** How partner money moves, and which bank account it moves through when the server asks for one. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { outlineButton } from "@/components/page-kit/styles";
import { ChoiceField, SelectField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { partnerEquityNeedsBank } from "@/lib/partnerEquityBank";
import { cn } from "@/lib/utils";
import type { Read } from "../front/useAccountingReads";
import { answerOf, askAgain, useReportedFailure } from "../page/answers";
import type { Said } from "../page/said";
import type { MoneyKind } from "./PartnerRows";
import { METHOD_WORDS, METHODS, type Method } from "./partnersView";

type Answers = { banks: FunctionReturnType<typeof api.partnerEquity.listBankOptions> };
type Banks = Read<Answers["banks"]>;

/** Nothing is chosen for anyone. `bank` is empty until an account is chosen. */
export type Way = Readonly<{ method: Method | null; bank: string }>;
export const NO_WAY: Way = { method: null, bank: "" };

const needsBank = ({ method }: Way, kind: MoneyKind) => method !== null && partnerEquityNeedsBank(kind, method);

/** The accounts, read only once a way that needs one is chosen. */
export function usePartnerBanks(orgId: Id<"organizations">, way: Way, kind: MoneyKind) {
  const asks = needsBank(way, kind);
  const [letGo, setLetGo] = useState<readonly "banks"[]>([]);
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(asks && letGo.length === 0 ? { banks: { query: api.partnerEquity.listBankOptions, args: { orgId } } } : {}),
    }),
    [orgId, asks, letGo],
  );
  const answers: Record<string, unknown> = useQueries(queries);
  useReportedFailure("accounting-partner-banks", answers);
  return { banks: answerOf<Answers, "banks">(answers, "banks", asks), retry: () => askAgain(setLetGo, ["banks"]) };
}

/** Where the money goes to or comes from, and the account to send. Null while that is not settled. */
export function placeOf(way: Way, kind: MoneyKind, banks: Banks, t: Said["t"]): Readonly<{ name: string; bankAccountId?: Id<"bankAccounts"> }> | null {
  if (way.method === null) return null;
  if (!needsBank(way, kind)) return { name: t(way.method === "CHEQUE" ? "PartnersToCheques" : "PartnersToBox") };
  const bank = banks.state === "ready" ? banks.data.banks.find(({ _id }) => _id === way.bank) : undefined;
  return bank ? { name: bank.name, bankAccountId: bank._id } : null;
}

export function PlaceFields({ way, onWay, kind, currency, banks, onRetry, tried, said: { t } }: Readonly<{
  way: Way;
  onWay: (way: Way) => void;
  kind: MoneyKind;
  currency: string;
  banks: Banks;
  onRetry: () => void;
  tried: boolean;
  said: Said;
}>) {
  const into = kind === "CONTRIBUTION";
  return (
    <>
      <ChoiceField
        wide
        label={t(into ? "PartnersHowPut" : "PartnersHowTook")}
        value={way.method}
        onChange={(method) => onWay({ method, bank: "" })}
        options={METHODS.map((method) => [method, t(METHOD_WORDS[method])] as const)}
        error={tried && way.method === null ? t("PartnersNeedMethod") : undefined}
      />
      {banks.state === "loading" && <p role="status" className="font-bold text-(--show-amber-text) sm:col-span-full">{t("PartnersBanksReading")}</p>}
      {banks.state === "failed" && (
        <div role="alert" className="sm:col-span-full">
          <p className="font-bold">{t("PartnersBanksUnread")}</p>
          <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-2")}>{t("WorkRetry")}</button>
        </div>
      )}
      {banks.state === "ready" && banks.data.banks.length === 0 && (
        <p role="alert" className="font-bold text-(--show-accent-text) sm:col-span-full">
          {banks.data.truncated ? t("PartnersManyBanks") : interpolate(t("PartnersNoBank"), { currency })}
        </p>
      )}
      {banks.state === "ready" && banks.data.banks.length > 0 && (
        <SelectField
          wide
          label={t(into ? "PartnersIntoBank" : "PartnersFromBank")}
          value={way.bank}
          onChange={(bank) => onWay({ ...way, bank })}
          options={[["", t("PartnersChooseBank")], ...banks.data.banks.map((bank) => [bank._id, `${bank.name} · ${bank.currency}`] as const)]}
          error={tried && !banks.data.banks.some(({ _id }) => _id === way.bank) ? t("PartnersNeedBank") : undefined}
        />
      )}
    </>
  );
}

/** What pressing the button will do. It takes the keyboard when it comes into view, so that it is read first. */
export function Review({ children, onChange, said: { t } }: Readonly<{ children: ReactNode; onChange: () => void; said: Said }>) {
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => words.current?.focus(), []);
  return (
    <div className="space-y-4 sm:col-span-full">
      <div ref={words} tabIndex={-1} className="space-y-2 rounded-[14px] bg-(--show-panel) px-4 py-3.5 text-[1.0625rem] font-semibold focus-visible:outline-2 focus-visible:outline-(--show-accent-text)">
        {children}
      </div>
      <button type="button" onClick={onChange} className={outlineButton}>{t("PartnersChange")}</button>
    </div>
  );
}
