"use client";
import Link from "next/link";
import { CalmLine, StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { inText } from "@/components/settings/settingsChange";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import type { CompanyQuestion } from "./CompanyRow";
import { readinessOf, type Company } from "./companyTerms";
import type { Kind } from "./WhoField";

const TITLE_ID = "finance-needed";

/** What keeps the companies in use from being used, the most stopping thing first, with the one button for it. */
export function NeededNow({ orgId, companies, kinds, onAsk }: Readonly<{
  orgId: Id<"organizations">;
  companies: readonly Company[];
  /** Undefined while they load: then nothing is called complete. */
  kinds: readonly Kind[] | undefined;
  onAsk: (what: CompanyQuestion, company: Company) => void;
}>) {
  const { t, locale } = useLanguage();
  const active = companies.filter((company) => company.isActive);
  if (!active.length)
    return (
      <StatusPanel id={TITLE_ID} turn={t("FinCoTurn")} sentence={t("FinCoAllStopped")}>
        <p>{t("FinCoAllStoppedWhy")}</p>
      </StatusPanel>
    );

  // `quotes.saveQuote` refuses a quote with a finance company and no kind of work chosen.
  if (kinds?.length === 0)
    return (
      <StatusPanel id={TITLE_ID} turn={t("FinCoTurn")} sentence={t("FinCoNoKindShown")}>
        <p>{t("FinCoNoKindShownWhy")}</p>
        <Link href={`/${orgId}/settings/lead-sources`} className={`${mainButton} mt-5`}>
          {t("FinCoToKinds")}
        </Link>
      </StatusPanel>
    );

  const noFee = active.filter((company) => readinessOf(company) === "noFee");
  const short = noFee.length ? noFee : active.filter((company) => readinessOf(company) === "stopsLater");
  const [first, ...others] = short;
  if (!first) return kinds ? <CalmLine>{t("FinCoAllReady")}</CalmLine> : null;

  const lacksFee = noFee.length > 0;
  const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(others.map((company) => inText(company.name)));
  return (
    <StatusPanel
      id={TITLE_ID}
      turn={t("FinCoTurn")}
      sentence={t(lacksFee ? "FinCoNeedsFee" : "FinCoNeedsAnswer")}
      values={{ name: first.name }}
    >
      <p>{t(lacksFee ? "FinCoNeedsFeeWhy" : "FinCoNeedsAnswerWhy")}</p>
      {others.length > 0 && <p className="mt-1 text-muted-foreground">{interpolate(t("FinCoAlso"), { names })}</p>}
      <button type="button" onClick={() => onAsk(lacksFee ? "fee" : "terms", first)} className={`${mainButton} mt-5`}>
        {t(lacksFee ? "FinCoFillFee" : "FinCoCompleteTerms")}
      </button>
    </StatusPanel>
  );
}
