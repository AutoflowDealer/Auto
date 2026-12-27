/** Match keyboard variants without changing the displayed model, query or URL. */
export function inventorySearchText(value: string, compact = false) {
  return value.normalize("NFC").toLowerCase()
    .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit >= "۰" ? 0x06f0 : 0x0660)))
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[\s-]+/g, compact ? "" : " ").trim();
}
