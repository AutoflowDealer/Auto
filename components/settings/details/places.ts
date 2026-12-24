/** The countries the page offers. A country is stored by its English name, as it was typed before. */
export const COUNTRIES = [
  { id: "JO", stored: "Jordan", timeZone: "Asia/Amman" },
  { id: "SA", stored: "Saudi Arabia", timeZone: "Asia/Riyadh" },
  { id: "AE", stored: "United Arab Emirates", timeZone: "Asia/Dubai" },
  { id: "KW", stored: "Kuwait", timeZone: "Asia/Kuwait" },
  { id: "EG", stored: "Egypt", timeZone: "Africa/Cairo" },
  { id: "QA", stored: "Qatar", timeZone: "Asia/Qatar" },
  { id: "BH", stored: "Bahrain", timeZone: "Asia/Bahrain" },
  { id: "OM", stored: "Oman", timeZone: "Asia/Muscat" },
] as const;

/** Each currency goes to the server with its own symbol. */
export const CURRENCY_SYMBOLS = {
  JOD: "د.أ",
  SAR: "ر.س",
  AED: "د.إ",
  KWD: "د.ك",
  EGP: "ج.م",
  QAR: "ر.ق",
  BHD: "د.ب",
  OMR: "ر.ع",
} as const;
export type OfferedCurrency = keyof typeof CURRENCY_SYMBOLS;
export const CURRENCIES = Object.keys(CURRENCY_SYMBOLS) as OfferedCurrency[];

export const COLOURS = [
  { id: "brick", hex: "#b4412c" },
  { id: "navy", hex: "#1e3a6e" },
  { id: "green", hex: "#2c664c" },
  { id: "black", hex: "#1c1917" },
] as const;
