// @vitest-environment node
import { describe, expect, test } from "vitest";
import { SUPPORTED_CURRENCIES } from "../../../orgSettings";
import { decideLeadReply, fillSlots, type LeadReplyInput, type LeadVehicleFacts } from "./decideLeadReply";
import { LEAD_INTENTS, type LeadIntent, type LeadReading } from "./leadReading";
import { REPLY_SENTENCES } from "./replySentences";

const CAR: LeadVehicleFacts = {
  make: "Kia",
  model: "Niro",
  year: 2022,
  status: "AVAILABLE",
  mileage: 45200,
  color: "White",
  transmission: "Automatic",
  inspectionPassed: true,
};
const DEALER = { name: "Test Motors", address: "Example Street", hours: "9 to 6" };
const VISIT = { preferredDate: "2026-12-28", preferredTime: "14:30" };
const PHONE = "0790000000";

type Overrides = Partial<Omit<LeadReplyInput, "reading">> & { reading?: Partial<LeadReading> };

function decide(intents: LeadIntent[], { reading, ...rest }: Overrides = {}) {
  return decideLeadReply({
    reading: { intents, customerName: null, phone: null, preferredDate: null, preferredTime: null, ...reading },
    locale: "en",
    vehicle: CAR,
    dealership: DEALER,
    withinHours: true,
    isFirstReply: false,
    ...rest,
  });
}

describe("opening and order", () => {
  test("the first reply starts with firstContact, which replaces greeting", () => {
    expect(decide(["greeting"], { isFirstReply: true }).keys).toEqual(["firstContact"]);
    expect(decide(["location"], { isFirstReply: true }).keys).toEqual(["firstContact", "location"]);
  });

  test("later, greeting appears only when it is the only intent", () => {
    expect(decide(["greeting"]).keys).toEqual(["greeting"]);
    expect(decide(["greeting", "location"]).keys).toEqual(["location"]);
  });

  test("without a dealership name the first reply sends nothing and hands over", () => {
    expect(decide(["availability"], { isFirstReply: true, dealership: { ...DEALER, name: " " } })).toEqual({
      keys: [],
      text: "",
      handover: true,
      visitRequest: null,
    });
  });

  test("facts come in a fixed order and end with one closing", () => {
    expect(decide(["location", "specs", "availability"])).toEqual({
      keys: ["available", "specs", "location", "inviteVisit"],
      text: [
        "The 2022 Kia Niro is still with us and ready to view.",
        "Its details: 45,200 km, White, Automatic transmission, and it has passed inspection.",
        "Our showroom is at Example Street, open 9 to 6. You're welcome any time.",
        "Would you like to come and see it and take a test drive? Tell me which day and time suit you.",
      ].join("\n"),
      handover: false,
      visitRequest: null,
    });
  });
});

describe("car answers", () => {
  test("no car: whichCar once, no invite", () => {
    expect(decide(["availability", "specs"], { vehicle: null }).keys).toEqual(["whichCar"]);
    expect(decide(["availability", "book_visit"], { vehicle: null }).keys).toEqual(["whichCar"]);
  });

  test.each([
    [["book_visit"], {}, ["whichCar"]],
    [["location", "book_visit"], {}, ["location", "whichCar"]],
    [["book_visit"], { preferredDate: "2026-12-28" }, ["whichCar"]],
    [["book_visit"], { preferredTime: "14:30" }, ["whichCar"]],
  ] as const)("no car and no complete day and time: %o %o asks which car, never invites", (intents, reading, expected) => {
    expect(decide([...intents], { vehicle: null, reading }).keys).toEqual(expected);
  });

  test("a visit with a handover and no car asks nothing", () => {
    expect(decide(["book_visit", "price"], { vehicle: null }).keys).toEqual(["handover"]);
  });

  test("no car with a handover: no question the agent would not hear answered", () => {
    expect(decide(["availability", "price"], { vehicle: null }).keys).toEqual(["handover"]);
  });

  test.each(["RESERVED", "SOLD", "IN_INSPECTION", "IN_REPAIR", "ARCHIVED", "SOURCING"] as const)(
    "%s: notAvailable, handover, no specs",
    (status) => {
      const asked: LeadIntent[][] = [["availability", "specs"], ["specs"], ["book_visit"]];
      for (const intents of asked) {
        const decision = decide(intents, { vehicle: { ...CAR, status } });
        expect(decision.keys).toEqual(["notAvailable", "handover"]);
        expect(decision.handover).toBe(true);
      }
    }
  );

  test.each([
    ["en", { color: " " }, "Its details: 45,200 km, Automatic transmission, and it has passed inspection."],
    ["en", { mileage: Number.NaN, inspectionPassed: false }, "Its details: White, Automatic transmission."],
    ["en", { transmission: "" }, "Its details: 45,200 km, White, and it has passed inspection."],
    ["ar", { color: "" }, "مواصفاتها: الممشى 45,200 كم، الجير Automatic، ومفحوصة."],
    ["ar", { mileage: -1, transmission: "{model}" }, "مواصفاتها: اللون White، ومفحوصة."],
  ] as const)("specs in %s drops the clause of a missing value %o", (locale, change, expected) => {
    expect(decide(["specs"], { locale, vehicle: { ...CAR, ...change } }).text.split("\n")[0]).toBe(expected);
  });

  test("specs with nothing to say hands over, even when the inspection passed", () => {
    const vehicle = { ...CAR, mileage: Number.NaN, color: "", transmission: "" };
    expect(decide(["specs"], { vehicle }).keys).toEqual(["handover"]);
  });

  test("a car that cannot be named hands over", () => {
    expect(decide(["availability"], { vehicle: { ...CAR, model: "{model}" } }).keys).toEqual(["handover"]);
    expect(decide(["availability"], { vehicle: { ...CAR, make: "" } }).keys).toEqual(["handover"]);
  });
});

describe("location", () => {
  test.each([
    ["en", { hours: null }, "Our showroom is at Example Street. You're welcome any time."],
    ["en", { address: null }, "Our showroom is open 9 to 6. You're welcome any time."],
    ["ar", { hours: null }, "معرضنا في Example Street. أهلاً فيك بأي وقت."],
    ["ar", { address: null }, "دوامنا 9 to 6. أهلاً فيك بأي وقت."],
  ] as const)("%s drops the missing clause %o", (locale, change, expected) => {
    expect(decide(["location"], { locale, dealership: { ...DEALER, ...change } }).text).toBe(expected);
  });

  test("with neither it hands over", () => {
    expect(decide(["location"], { dealership: { ...DEALER, address: null, hours: null } }).keys).toEqual(["handover"]);
  });
});

describe("handover", () => {
  test.each(["price", "financing", "discount", "trade_in", "complaint", "other"] as const)("%s hands over, by the hour", (intent) => {
    expect(decide([intent])).toMatchObject({ keys: ["handover"], handover: true });
    expect(decide([intent], { withinHours: false }).keys).toEqual(["handoverAfterHours"]);
  });

  test("the facts are answered and the handover is the closing", () => {
    expect(decide(["availability", "price"]).keys).toEqual(["available", "handover"]);
    expect(decide(["specs", "wants_person"]).keys).toEqual(["specs", "handoverRequested"]);
  });

  test("a request for a person wins over the other handover reasons, at any hour", () => {
    expect(decide(["price", "wants_person"], { withinHours: false }).keys).toEqual(["handoverRequested"]);
  });

  test("a handover never asks for a visit, but keeps the day and time for staff", () => {
    const decision = decide(["book_visit", "discount"], { reading: { ...VISIT, phone: PHONE } });
    expect(decision.keys).toEqual(["handover"]);
    expect(decision.visitRequest).toEqual({ date: "2026-12-28", time: "14:30" });
  });
});

describe("visit", () => {
  test("day, time and phone: the request is noted, by the hour", () => {
    const reading = { ...VISIT, phone: PHONE };
    expect(decide(["book_visit"], { reading, vehicle: null })).toEqual({
      keys: ["visitRequested"],
      text: "I've noted your request for Monday, 28 December at 14:30. A colleague will confirm it shortly.",
      handover: false,
      visitRequest: { date: "2026-12-28", time: "14:30" },
    });
    expect(decide(["book_visit"], { reading, locale: "ar", withinHours: false }).text).toBe(
      "سجّلت طلبك يوم الاثنين، 28 كانون الأول الساعة 14:30. زميلنا رح يتواصل معك الصبح ويأكدلك الموعد."
    );
  });

  test("no phone: ask for it and keep the request", () => {
    expect(decide(["book_visit"], { reading: VISIT })).toMatchObject({
      keys: ["askPhone"],
      visitRequest: { date: "2026-12-28", time: "14:30" },
    });
  });

  test.each([{ preferredDate: "2026-12-28" }, { preferredTime: "14:30" }])("only %o: invite again, no request", (reading) => {
    expect(decide(["book_visit"], { reading: { ...reading, phone: PHONE } })).toMatchObject({
      keys: ["inviteVisit"],
      visitRequest: null,
    });
  });
});

describe("missing and money values are never stated", () => {
  const NO_MILEAGE = "Its details: White, Automatic transmission, and it has passed inspection.";

  test.each([
    [0, NO_MILEAGE],
    [0.4, NO_MILEAGE],
    [45200.1234, "Its details: 45,200 km, White, Automatic transmission, and it has passed inspection."],
  ])("mileage %d is shown in whole kilometres or not at all", (mileage, expected) => {
    expect(decide(["specs"], { vehicle: { ...CAR, mileage } }).text.split("\n")[0]).toBe(expected);
  });

  test.each([
    ["en", { color: "Unknown" }, "Its details: 45,200 km, Automatic transmission, and it has passed inspection."],
    ["en", { transmission: " N/A " }, "Its details: 45,200 km, White, and it has passed inspection."],
    ["ar", { color: "غير معروف" }, "مواصفاتها: الممشى 45,200 كم، الجير Automatic، ومفحوصة."],
    ["ar", { color: "أبيض 8500 دينار" }, "مواصفاتها: الممشى 45,200 كم، الجير Automatic، ومفحوصة."],
    ["ar", { transmission: "Automatic 8500 د.أ" }, "مواصفاتها: الممشى 45,200 كم، اللون White، ومفحوصة."],
    ["en", { color: "White €8500" }, "Its details: 45,200 km, Automatic transmission, and it has passed inspection."],
  ] as const)("specs in %s treats %o as missing", (locale, change, expected) => {
    expect(decide(["specs"], { locale, vehicle: { ...CAR, ...change } }).text.split("\n")[0]).toBe(expected);
  });

  test("a model carrying an amount is not named: the reply only hands over", () => {
    const decision = decide(["availability", "price"], { vehicle: { ...CAR, model: "Niro — 8500 JOD" } });
    expect(decision.text).toBe(REPLY_SENTENCES.handover.en);
  });

  test("an amount glued to its currency drops the address", () => {
    const dealership = { ...DEALER, address: "Example Street 8500JD" };
    expect(decide(["location"], { dealership }).text).toBe("Our showroom is open 9 to 6. You're welcome any time.");
  });

  test("numbers and look-alike words without a currency still pass, and the legal name is kept", () => {
    const decision = decide(["availability", "location"], {
      isFirstReply: true,
      vehicle: { ...CAR, make: "Dodge", model: "RAM 1500" },
      dealership: { name: "Dinar Motors", address: "JDM Street, شارع د.أحمد", hours: "9:00 - 18:00" },
    });
    expect(decision.keys).toEqual(["firstContact", "available", "location", "inviteVisit"]);
    expect(decision.text).toContain("Dinar Motors");
    expect(decision.text).toContain("Dodge RAM 1500");
    expect(decision.text).toContain("JDM Street, شارع د.أحمد, open 9:00 - 18:00.");
  });
});

describe("no currency the app supports is stated", () => {
  const namedModel = (model: string) => decide(["availability", "price"], { vehicle: { ...CAR, model } }).text;

  test.each(SUPPORTED_CURRENCIES)("an amount in %s, spaced or glued, drops the model", (code) => {
    expect(namedModel(`Niro — 8500 ${code}`)).toBe(REPLY_SENTENCES.handover.en);
    expect(namedModel(`Niro 8500${code}`)).toBe(REPLY_SENTENCES.handover.en);
  });

  test.each([
    "JD", "JDs", "dinar", "dinars", "riyal", "riyals", "rial", "rials", "dirham", "dirhams",
    "pound", "pounds", "dollar", "dollars", "euro", "euros", "yen", "lira", "liras",
  ])("an amount in %s drops the model", (word) => {
    expect(namedModel(`Niro — 8500 ${word}`)).toBe(REPLY_SENTENCES.handover.en);
  });

  test.each([
    "دينار", "دنانير", "ريال", "ريالات", "درهم", "دراهم", "جنيه", "جنيهات", "دولار", "يورو", "ين", "ليرة", "ليرات", "الين", "اليِنّ", "بالين", "للين", "باوند",
    "د.أ", "د.ا", "د.إ", "د.ك", "د.ب", "ر.س", "ر.ق", "ر.ع", "ج.م",
  ])("an amount in %s drops the model", (word) => {
    expect(namedModel(`Niro — 8500 ${word}`)).toBe(REPLY_SENTENCES.handover.en);
  });

  test("an amount in the opening hours drops the hours", () => {
    const dealership = { ...DEALER, hours: "9 to 6, visit fee 5 SAR" };
    expect(decide(["location"], { dealership }).text).toBe("Our showroom is at Example Street. You're welcome any time.");
  });

  test.each([
    ["a fullwidth code", "\uFF33\uFF21\uFF32"],
    ["vowel marks", "رِيَال"],
    ["a tatweel", "ري\u0640ال"],
    ["a zero-width space", "S\u200BAR"],
    ["the riyal sign", "\uFDFC"],
  ])("an amount written with %s drops the model", (_how, currency) => {
    expect(namedModel(`Niro — 8500 ${currency}`)).toBe(REPLY_SENTENCES.handover.en);
  });

  test("a fullwidth amount in the dealership name counts as unnamed", () => {
    const dealership = { ...DEALER, name: "Test Motors — 8500 \uFF33\uFF21\uFF32" };
    expect(decide(["availability"], { isFirstReply: true, dealership }).text).toBe("");
  });

  test.each(["JDM Street", "شارع د.أحمد", "شارع فلسطين", "شارع بين الدوارين", "شارع درب التبانة", "9:00 - 18:00"])("%s is not money", (address) => {
    expect(decide(["location"], { dealership: { ...DEALER, address } }).text).toContain(address);
  });

  test("a dealership name carrying an amount counts as unnamed", () => {
    const dealership = { ...DEALER, name: "Test Motors — 8500 JOD" };
    expect(decide(["availability"], { isFirstReply: true, dealership })).toEqual({
      keys: [],
      text: "",
      handover: true,
      visitRequest: null,
    });
  });

  test("an amount in Arabic digits in the dealership name counts as unnamed", () => {
    const dealership = { ...DEALER, name: "Test Motors ٨٥٠٠ JOD" };
    expect(decide(["availability"], { isFirstReply: true, dealership })).toMatchObject({ text: "", handover: true });
  });
});

describe("a stored question is not repeated", () => {
  test.each(["availability", "price"] as const)("beside location + %s, a question in the hours or address is dropped", (other) => {
    const reply = (change: Partial<typeof DEALER>) => decide(["location", other], { dealership: { ...DEALER, ...change } }).text;

    const askingHours = reply({ hours: "9 to 6. Need directions?" });
    expect(askingHours).toContain("Our showroom is at Example Street. You're welcome any time.");
    expect(askingHours).not.toContain("Need directions");

    const askingAddress = reply({ address: "شارع المثال، تعرفه؟" });
    expect(askingAddress).toContain("Our showroom is open 9 to 6. You're welcome any time.");
    expect(askingAddress).not.toContain("تعرفه");
  });
});

describe("only plain stored text is used", () => {
  const namedModel = (model: string) => decide(["availability", "price"], { vehicle: { ...CAR, model } }).text;
  const addressReply = (address: string) => decide(["location"], { dealership: { ...DEALER, address } }).text;
  const HOURS_ONLY = "Our showroom is open 9 to 6. You're welcome any time.";

  test.each([
    ["hidden fullwidth code", "Niro\u200B\uFF33\uFF21\uFF32 8500"],
    ["new riyal sign", "Niro — 8500 \u20C1"],
    ["spaced dinar abbreviation", "Niro — 8500 د. أ"],
    ["spaced riyal abbreviation", "Niro — 8500 ر. س"],
    ["misspelled pound", "Niro — 8500 جنية"],
  ])("a model with a %s is not named", (_what, model) => {
    expect(namedModel(model)).toBe(REPLY_SENTENCES.handover.en);
  });

  test("a dealership name in look-alike characters counts as unnamed", () => {
    const dealership = { ...DEALER, name: "Test Motors — \uFF33\uFF21\uFF32 \u2078\u2075\u2070\u2070" };
    expect(decide(["availability"], { isFirstReply: true, dealership }).text).toBe("");
  });

  test.each(["Need directions\uFE56", "Need directions\uFF1F"])("the address %s is dropped", (address) => {
    expect(addressReply(address)).toBe(HOURS_ONLY);
  });

  test.each(["شارع المَدِينَة", "Citroën", "شارع المثال، عمّان", "Smith & Sons (Amman)"])("the address %s is kept as stored", (address) => {
    expect(addressReply(address)).toContain(address);
  });

  test("Arabic digits in the hours are kept as stored", () => {
    const dealership = { ...DEALER, hours: "٩:٠٠ - ١٨:٠٠" };
    expect(decide(["location"], { dealership }).text).toContain("٩:٠٠ - ١٨:٠٠");
  });

  test.each(["Niro 8500 ينًا", "Niro 8,500", "Niro ٨،٥٠٠", "Niro 12,500,000", "Niro 8.500", "Niro 8'500", "Niro 8’500"])("the model %s is not named", (model) => {
    expect(namedModel(model)).toBe(REPLY_SENTENCES.handover.en);
  });

  test("الينا, typed without its hamza, is not yen", () => {
    expect(addressReply("تفضل الينا، شارع المثال")).toContain("تفضل الينا، شارع المثال");
  });

  test("numbers without a thousands separator are kept as stored", () => {
    expect(decide(["availability"], { vehicle: { ...CAR, model: "RAM 1500" } }).text).toContain("RAM 1500");
    const dealership = { ...DEALER, hours: "9,10,11" };
    expect(decide(["location"], { dealership }).text).toContain("9,10,11");
    for (const address of ["Street 12, 345 Building", "Building 1,20"]) expect(addressReply(address)).toContain(address);
    const dotted = { ...DEALER, hours: "9.30 - 18.00" };
    expect(decide(["location"], { dealership: dotted }).text).toContain("9.30 - 18.00");
    expect(decide(["availability"], { vehicle: { ...CAR, model: "Mazda 3 2.0" } }).text).toContain("Mazda 3 2.0");
  });
});

describe("one question per reply", () => {
  const asked = (reading: Partial<LeadReading>) => decide(["availability", "book_visit"], { vehicle: null, reading });

  test("which car is asked alone, and the day and time are still kept", () => {
    expect(asked(VISIT)).toMatchObject({ keys: ["whichCar"], visitRequest: { date: "2026-12-28", time: "14:30" } });
  });

  test("with a phone the request is still noted", () => {
    expect(asked({ ...VISIT, phone: PHONE }).keys).toEqual(["whichCar", "visitRequested"]);
  });
});

describe("a handover says the approved sentence and nothing else", () => {
  test.each(["price", "financing", "discount", "trade_in", "complaint", "other", "wants_person"] as const)("%s", (intent) => {
    for (const locale of ["en", "ar"] as const) {
      const key = intent === "wants_person" ? "handoverRequested" : "handover";
      const afterHoursKey = intent === "wants_person" ? "handoverRequested" : "handoverAfterHours";
      expect(decide([intent], { locale }).text).toBe(REPLY_SENTENCES[key][locale]);
      expect(decide([intent], { locale, withinHours: false }).text).toBe(REPLY_SENTENCES[afterHoursKey][locale]);
    }
  });
});

describe("length", () => {
  test("a reply over 1,000 bytes drops the answers whole and hands over", () => {
    const dealership = { ...DEALER, address: "x".repeat(1000) };
    expect(decide(["availability", "location"], { dealership, isFirstReply: true })).toMatchObject({
      keys: ["firstContact", "handover"],
      handover: true,
    });
  });
});

describe("slot values are plain data", () => {
  test("a value is inserted once and literally", () => {
    expect(fillSlots("{make} {model}", { make: "{model}", model: "$&" })).toBe("{model} $&");
  });

  test("an unfilled slot throws rather than reach a customer", () => {
    expect(() => fillSlots("{make}", {})).toThrow("make");
  });
});

describe("over every pair of intents, locale, car, hours and turn", () => {
  const intentSets = LEAD_INTENTS.flatMap((first, index) => LEAD_INTENTS.slice(index).map((second) => [...new Set([first, second])]));
  const cars = [CAR, { ...CAR, status: "SOLD" as const }, null];
  const readings = [{}, VISIT, { ...VISIT, phone: PHONE }];
  const flags = [true, false];

  test("no money, leftover brace, customer name or phone reaches the text", () => {
    let checked = 0;
    for (const intents of intentSets)
      for (const locale of ["en", "ar"] as const)
        for (const vehicle of cars)
          for (const extra of readings)
            for (const withinHours of flags)
              for (const isFirstReply of flags) {
                const reading = { ...extra, customerName: "Zzyzx Customer" };
                const { text, keys } = decide(intents, { locale, vehicle, withinHours, isFirstReply, reading });
                expect(text).not.toMatch(/JOD|\bJD\b|دينار|\$|السعر|price|[{}]|Zzyzx|0790000000/i);
                expect(keys).not.toContain("visitConfirmed");
                expect(keys).not.toContain("commentReply");
                expect(text).not.toBe("");
                checked += 1;
              }
    // 78 intent sets x 2 locales x 3 cars x 3 readings x 2 x 2.
    expect(checked).toBe(5616);
  });
});
