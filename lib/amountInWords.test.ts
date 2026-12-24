import { describe, expect, test } from "vitest";
import { amountInWords } from "./amountInWords";

describe("an amount in Arabic words", () => {
  test.each([
    [0, "صفر دينار أردني"],
    [1, "دينار أردني واحد"],
    [2, "ديناران أردنيان"],
    [3, "ثلاثة دنانير أردنية"],
    [10, "عشرة دنانير أردنية"],
    [11, "أحد عشر ديناراً أردنياً"],
    [12, "اثنا عشر ديناراً أردنياً"],
    [18, "ثمانية عشر ديناراً أردنياً"],
    [20, "عشرون ديناراً أردنياً"],
    [21, "واحد وعشرون ديناراً أردنياً"],
    [99, "تسعة وتسعون ديناراً أردنياً"],
    [100, "مئة دينار أردني"],
    [101, "مئة دينار أردني ودينار أردني واحد"],
    [102, "مئة دينار أردني وديناران أردنيان"],
    [103, "مئة وثلاثة دنانير أردنية"],
    [200, "مئتا دينار أردني"],
    [250, "مئتان وخمسون ديناراً أردنياً"],
    [800, "ثمانمئة دينار أردني"],
    [1000, "ألف دينار أردني"],
    [1001, "ألف دينار أردني ودينار أردني واحد"],
    [2000, "ألفا دينار أردني"],
    [2200, "ألفان ومئتا دينار أردني"],
    [3000, "ثلاثة آلاف دينار أردني"],
    [11000, "أحد عشر ألف دينار أردني"],
    [22610, "اثنان وعشرون ألفاً وستمئة وعشرة دنانير أردنية"],
    [100000, "مئة ألف دينار أردني"],
    [101000, "مئة ألف وألف دينار أردني"],
    [200000, "مئتا ألف دينار أردني"],
    [1000000, "مليون دينار أردني"],
    [2000000, "مليونا دينار أردني"],
    [3500000, "ثلاثة ملايين وخمسمئة ألف دينار أردني"],
    [1000000000, "مليار دينار أردني"],
  ])("%d dinars", (amount, words) => {
    expect(amountInWords(amount, "JOD", "ar")).toBe(words);
  });

  test("dinars and fils, and fils alone", () => {
    expect(amountInWords(1250.5, "JOD", "ar")).toBe("ألف ومئتان وخمسون ديناراً أردنياً وخمسمئة فلس");
    expect(amountInWords(5.001, "JOD", "ar")).toBe("خمسة دنانير أردنية وفلس واحد");
    expect(amountInWords(0.75, "JOD", "ar")).toBe("سبعمئة وخمسون فلساً");
  });

  test("a feminine small unit turns its number around", () => {
    expect(amountInWords(1.03, "SAR", "ar")).toBe("ريال سعودي واحد وثلاث هللات");
    expect(amountInWords(0.11, "SAR", "ar")).toBe("إحدى عشرة هللةً");
    expect(amountInWords(0.12, "SAR", "ar")).toBe("اثنتا عشرة هللةً");
    expect(amountInWords(0.18, "SAR", "ar")).toBe("ثماني عشرة هللةً");
    expect(amountInWords(0.21, "SAR", "ar")).toBe("إحدى وعشرون هللةً");
    expect(amountInWords(0.28, "SAR", "ar")).toBe("ثمانٍ وعشرون هللةً");
    expect(amountInWords(0.108, "OMR", "ar")).toBe("مئة وثماني بيسات");
  });
});

describe("an amount in English words", () => {
  test.each([
    [0, "Zero Jordanian dinars"],
    [1, "One Jordanian dinar"],
    [21, "Twenty-one Jordanian dinars"],
    [100, "One hundred Jordanian dinars"],
    [1250.5, "One thousand two hundred fifty Jordanian dinars and five hundred fils"],
    [22610, "Twenty-two thousand six hundred ten Jordanian dinars"],
    [3000001.001, "Three million one Jordanian dinars and one fils"],
    [0.75, "Seven hundred fifty fils"],
  ])("%d dinars", (amount, words) => {
    expect(amountInWords(amount, "JOD", "en")).toBe(words);
  });
});

describe("the decimals are the currency's own", () => {
  test("half a dinar is five hundred fils, half a dollar fifty cents", () => {
    expect(amountInWords(1.5, "JOD", "en")).toBe("One Jordanian dinar and five hundred fils");
    expect(amountInWords(1.5, "USD", "en")).toBe("One US dollar and fifty cents");
    expect(amountInWords(1.01, " usd ", "en")).toBe("One US dollar and one cent");
  });

  test("ordinary decimal amounts are not lost to binary rounding", () => {
    expect(amountInWords(1.005, "JOD", "en")).toBe("One Jordanian dinar and five fils");
    expect(amountInWords(22610.29, "USD", "en")).toBe("Twenty-two thousand six hundred ten US dollars and twenty-nine cents");
  });

  test.each(["JOD", "KWD", "BHD", "OMR", "USD", "EUR", "GBP", "SAR", "AED", "QAR", "EGP", "JPY"])(
    "%s has words in both languages",
    (currency) => {
      expect(amountInWords(5, currency, "en")).toMatch(/^Five /);
      expect(amountInWords(5, currency, "ar")).toMatch(/^خمسة /);
    },
  );
});

test("what adding decimals leaves behind takes no words away: 0.1 + 0.2 is three hundred fils", () => {
  expect(amountInWords(0.1 + 0.2, "JOD", "en")).toBe("Three hundred fils");
  expect(amountInWords(0.1 + 0.2, "JOD", "ar")).toBe(amountInWords(0.3, "JOD", "ar"));
});

describe("no words rather than wrong words", () => {
  test.each([
    ["an unknown currency", 5, "XYZ"],
    ["a currency sign instead of a code", 5, "JD"],
    ["no currency", 5, undefined],
    ["a negative amount", -1, "JOD"],
    ["not a number", Number.NaN, "JOD"],
    ["infinity", Number.POSITIVE_INFINITY, "JOD"],
    ["more decimals than the dinar has", 1.0005, "JOD"],
    ["fils of a dollar", 1.005, "USD"],
    ["a fraction of a yen", 1.5, "JPY"],
    ["an amount past the named numbers", 1e12, "JOD"],
  ])("%s", (_name, amount, currency) => {
    expect(amountInWords(amount, currency, "ar")).toBeNull();
    expect(amountInWords(amount, currency, "en")).toBeNull();
  });
});
