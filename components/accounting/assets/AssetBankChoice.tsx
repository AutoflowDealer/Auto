/** The bank that pays for an item, or that receives what it was sold for. Moved unchanged from the old screen (SCRUM-1207). */
import type { FunctionReturnType } from "convex/server";
import type { useLanguage } from "@/components/providers/LanguageProvider";
import type { api } from "@/convex/_generated/api";

type AssetBankOptions = FunctionReturnType<typeof api.fixedAssets.listBankOptions> | undefined;

export function AssetBankChoice({
  inputId, value, onChange, options, incoming, t,
}: Readonly<{
  inputId: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  options: AssetBankOptions;
  incoming: boolean;
  t: ReturnType<typeof useLanguage>["t"];
}>) {
  const eligible = options?.banks.find((bank) => bank._id === value);
  const unavailable = options?.truncated === true;
  const empty = options !== undefined && !unavailable && options.banks.length === 0;
  const message = unavailable
    ? incoming ? "ReceiptTooManyBanks" : "DirectPaymentTooManyBanks"
    : empty ? incoming ? "ReceiptNoBank" : "DirectPaymentNoBank" : null;
  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="text-sm font-medium">
        {t(incoming ? "ReceiptBankAccount" : "DirectPaymentBankLabel")}
      </label>
      <select
        id={inputId}
        className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
        value={eligible?._id ?? ""}
        onChange={(event) => onChange(event.target.value || undefined)}
        disabled={options === undefined || unavailable || empty}
        required
        aria-describedby={message ? `${inputId}-status` : undefined}
      >
        <option value="">{t(options === undefined ? "CashDrawerLoadingBanks" : incoming ? "ReceiptSelectBank" : "DirectPaymentBankChoose")}</option>
        {(options?.banks ?? []).map((bank) => (
          <option key={bank._id} value={bank._id}>{bank.name} · {bank.currency}</option>
        ))}
      </select>
      {message && <p id={`${inputId}-status`} role="status" className="text-sm text-muted-foreground">{t(message)}</p>}
    </div>
  );
}
