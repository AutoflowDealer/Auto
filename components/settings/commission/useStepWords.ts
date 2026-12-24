import { useLanguage } from "@/components/providers/LanguageProvider";
import { inText } from "@/components/settings/settingsChange";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { limitScale, type StepLine } from "./steps";

/** How the page, and both dialogs, say an amount, a limit, a share and when a step counts. */
export function useStepWords(currency: string) {
  const { t, locale } = useLanguage();
  const money = (amount: number) => inText(formatMoneyDisplay(amount, currency, locale));
  /** A stored limit exactly as it is, also when it is finer than the currency. */
  const limit = (amount: number) => inText(formatMoneyDisplay(amount, currency, locale, limitScale(amount, currency)));
  const percent = (share: number) => inText(`${share}%`);
  const when = ({ from, to, unused, step }: StepLine): string => {
    if (unused) return interpolate(t("SetComStepFrom"), { from: limit(step.minProfitAmount) });
    if (from === undefined) return to === undefined ? t("SetComStepAll") : interpolate(t("SetComStepUnder"), { to: limit(to) });
    return to === undefined
      ? interpolate(t("SetComStepFrom"), { from: limit(from) })
      : interpolate(t("SetComStepBetween"), { from: limit(from), to: limit(to) });
  };
  return { money, limit, percent, when };
}
