import { supportedCurrencyScale } from "@/convex/utils/money";
import { parseTypedAmount } from "@/lib/moneyDisplay";

// The API accepts a major-unit Number. Refuse to open a confirmation if its
// decimal display or conversion back to minor units would change the entry.
// The server independently validates amounts and authorizes every payment.
export function exactAmount(text: string, currency: string) {
  const scale = supportedCurrencyScale(currency);
  if (scale === null) return false;
  const { minor } = parseTypedAmount(text, scale);
  if (minor === null || minor <= 0) return false;
  const major = Number(text);
  return (
    parseTypedAmount(String(major), scale).minor === minor &&
    Math.round(major * 10 ** scale) === minor
  );
}
