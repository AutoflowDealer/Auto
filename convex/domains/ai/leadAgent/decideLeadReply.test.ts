// @vitest-environment node
import { describe, expect, test } from "vitest";
import { decideLeadReply, fillSlots, type LeadReplyInput, type LeadVehicleFacts } from "./decideLeadReply";
import { LEAD_INTENTS, type LeadIntent, type LeadReading } from "./leadReading";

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
