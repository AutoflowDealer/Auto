import type { DirectPaymentBankOptions } from "./handoverCosts/types";

export type { DirectPaymentBankOptions };

/** Why the bank list offers less than expected. A list that could not be read is not the same as having no bank. */
export function CustodyBankAlerts({
  options,
  receivingBank,
  t,
}: Readonly<{ options: DirectPaymentBankOptions | undefined; receivingBank: boolean; t: (key: string) => string }>) {
  if (!options) return null;
  return (
    <>
      {options.truncated && (
        <p role="alert" className="text-xs text-destructive">
          {t(receivingBank ? "ReceiptTooManyBanks" : "DirectPaymentTooManyBanks")}
        </p>
      )}
      {options.failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("DealPageBanksFailed")}
        </p>
      )}
      {!options.failed && !options.truncated && options.banks.length === 0 && (
        <p role="alert" className="text-xs text-destructive">
          {t(receivingBank ? "ReceiptNoBank" : "DirectPaymentNoBank")}
        </p>
      )}
    </>
  );
}
