"use client";
import Link from "next/link";
import { CalmLine, StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { inText } from "@/components/settings/settingsChange";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import type { CompanyQuestion } from "./CompanyRow";
import { kindsUnknown, readinessOf, type Company, type Kinds } from "./companyTerms";

const TITLE_ID = "finance-needed";

/** What a company can lack, the most stopping first: how it is said, and the dialog that settles it. */
const GAPS = [
  { gap: "noFee", sentence: "FinCoNeedsFee", why: "FinCoNeedsFeeWhy", ask: "fee", button: "FinCoFillFee" },
  { gap: "noMatch", sentence: "FinCoNeedsKind", why: "FinCoWhy_noMatch", ask: "terms", button: "FinCoDecideWho" },
  { gap: "stopsLater", sentence: "FinCoNeedsAnswer", why: "FinCoNeedsAnswerWhy", ask: "terms", button: "FinCoCompleteTerms" },
] as const;

/** What keeps the companies in use from being used, the most stopping thing first, with the one button for it. */
export function NeededNow({ orgId, companies, kinds, onAsk }: Readonly<{
  orgId: Id<"organizations">;
  companies: readonly Company[];
  kinds: Kinds;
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

  const lacking = (gap: string) => active.filter((company) => readinessOf(company, kinds) === gap);
  const found = GAPS.find(({ gap }) => lacking(gap).length > 0);
  if (!found)
    return kinds ? (
      <CalmLine>{t("FinCoAllReady")}</CalmLine>
    ) : (
      <p role="status" className="text-muted-foreground">
        {t(kindsUnknown(kinds))}
      </p>
    );

  const [first, ...others] = lacking(found.gap);
  const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(others.map((company) => inText(company.name)));
  return (
    <StatusPanel id={TITLE_ID} turn={t("FinCoTurn")} sentence={t(found.sentence)} values={{ name: first.name }}>
      <p>{t(found.why)}</p>
      {others.length > 0 && <p className="mt-1 text-muted-foreground">{interpolate(t("FinCoAlso"), { names })}</p>}
      <button type="button" onClick={() => onAsk(found.ask, first)} className={`${mainButton} mt-5`}>
        {t(found.button)}
      </button>
    </StatusPanel>
  );
}
