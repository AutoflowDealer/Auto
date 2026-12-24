/** How the Transaction Register words a row: structured facts first, then the older stored sentences in Arabic. */

export type LedgerTransaction = {
  _id: string;
  type: "IN" | "OUT";
  amount: number;
  date: number;
  category: string;
  description: string;
  vehicleLabel?: string;
  customerName?: string;
  quoteReference?: string;
  reservationReference?: string;
};

export function translatedKey(t: (key: string) => string, key: string, fallback: string): string {
  const translated = t(key);
  return translated === key ? fallback : translated;
}

export function legacyArabicDescription(transaction: LedgerTransaction): string | null {
  const saleMatch = transaction.description.match(/^Sale of vehicle (.+?)(?: \(VIN: (.+)\))?$/);
  if (saleMatch) {
    const vin = saleMatch[2] ? ` (رقم الهيكل: ${saleMatch[2]})` : "";
    return `بيع مركبة ${saleMatch[1]}${vin}`;
  }

  const oldDepositMatch = transaction.description.match(/^Deposit held for quote (.+)$/i);
  if (oldDepositMatch) return `عربون محجوز للعرض ${oldDepositMatch[1]}`;

  const depositMatch = transaction.description.match(/^Deposit\s+—\s+(.+)\s+\((.+)\)$/);
  if (depositMatch) return `عربون - ${depositMatch[1]} - ${depositMatch[2]}`;

  const refundMatch = transaction.description.match(/^Deposit refunded\s+—\s+(.+)\s+\((.+)\)$/);
  if (refundMatch) return `استرداد عربون - ${refundMatch[1]} - ${refundMatch[2]}`;

  const expenseMatch = transaction.description.match(/^Expense:\s+(.+)\s+\((.+)\)$/);
  if (expenseMatch) return `مصروف: ${expenseMatch[1]} (${expenseMatch[2]})`;

  return null;
}

export function isArabicLedgerDescription(description: string): boolean {
  return /^(بيع مركبة|عربون|استرداد عربون|مصروف:)/.test(description);
}

function depositPrefix(type: "IN" | "OUT", locale: string): string {
  if (locale === "ar") return type === "OUT" ? "استرداد عربون" : "عربون";
  return type === "OUT" ? "Deposit refund" : "Deposit";
}

function saleVinFromDescription(description: string): string | null {
  return description.match(/\(VIN:\s*([^)]+)\)/i)?.[1]?.trim() ?? null;
}

function localizedDetails(transaction: LedgerTransaction, locale: string): string[] {
  if (locale === "ar") {
    return [
      transaction.quoteReference ? `العرض ${transaction.quoteReference}` : null,
      transaction.reservationReference ? `الحجز ${transaction.reservationReference}` : null,
      transaction.vehicleLabel,
      transaction.customerName ? `العميل ${transaction.customerName}` : null,
    ].filter((detail): detail is string => Boolean(detail));
  }

  return [
    transaction.quoteReference ? `Quote ${transaction.quoteReference}` : null,
    transaction.reservationReference ? `Reservation ${transaction.reservationReference}` : null,
    transaction.vehicleLabel,
    transaction.customerName ? `Customer ${transaction.customerName}` : null,
  ].filter((detail): detail is string => Boolean(detail));
}

export function enrichedDescription(transaction: LedgerTransaction, locale: string): string | null {
  const details = localizedDetails(transaction, locale);
  if (transaction.category === "DEPOSIT" && details.length > 0) {
    return `${depositPrefix(transaction.type, locale)} - ${details.join(" - ")}`;
  }
  if (transaction.category === "VEHICLE_SALE" && transaction.vehicleLabel) {
    const vin = saleVinFromDescription(transaction.description);
    if (locale === "ar") {
      const customer = transaction.customerName ? ` للعميل ${transaction.customerName}` : "";
      const vinText = vin ? ` (رقم الهيكل: ${vin})` : "";
      return `بيع مركبة ${transaction.vehicleLabel}${customer}${vinText}`;
    }

    const customer = transaction.customerName ? ` to ${transaction.customerName}` : "";
    const vinText = vin ? ` (VIN: ${vin})` : "";
    return `Sale of vehicle ${transaction.vehicleLabel}${customer}${vinText}`;
  }
  return null;
}
