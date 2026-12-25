import { expect, test, describe } from "vitest";
import { Id } from "../_generated/dataModel";
import { findNamedVehicle, messageContradictsVehicle } from "./namedVehicle";
import { matchMessageVehicle, matchVehicleFromText, suggestVehiclesFromText } from "./vehicleTextMatch";

function vehicle(
  id: string,
  overrides: Partial<{
    year: number;
    make: string;
    model: string;
    trim: string;
    vin: string;
    isDeleted: boolean;
  }> = {}
) {
  return {
    _id: id as Id<"vehicles">,
    year: 2025,
    make: "BYD",
    model: "Song Pro",
    trim: "Zero",
    vin: "1HGCM82633A004352",
    ...overrides,
  };
}

describe("matchVehicleFromText", () => {
  test("matches a vehicle from a concatenated make-model-year hashtag", () => {
    const songPro = vehicle("vehicle_song_pro");
    const qin = vehicle("vehicle_qin", { model: "Qin L", trim: undefined });

    expect(matchVehicleFromText("Interested in #BYDSongPro2025", [songPro, qin])).toBe(songPro._id);
  });

  test("matches caption text that uses Arabic-Indic digits for the year", () => {
    const songPro = vehicle("vehicle_song_pro");

    expect(matchVehicleFromText("#byd SONG PRO ZERO ٢٠٢٥", [songPro])).toBe(songPro._id);
  });

  test("does not auto-match a weak make-only hashtag", () => {
    const songPro = vehicle("vehicle_song_pro");

    expect(matchVehicleFromText("#BYD", [songPro])).toBeUndefined();
  });

  test("does not auto-match a model-only hashtag", () => {
    const songPro = vehicle("vehicle_song_pro");

    expect(matchVehicleFromText("#SongPro", [songPro])).toBeUndefined();
  });

  test("does not auto-match an internal id-like hashtag", () => {
    const songPro = vehicle("vehicle_song_pro");

    expect(matchVehicleFromText("#vehicle_song_pro", [songPro])).toBeUndefined();
  });

  test("does not auto-match when multiple vehicles share the same details", () => {
    const firstSongPro = vehicle("vehicle_song_pro_1");
    const secondSongPro = vehicle("vehicle_song_pro_2", { vin: "1HGCM82633A004353" });

    expect(matchVehicleFromText("#BYDSongPro2025", [firstSongPro, secondSongPro])).toBeUndefined();
  });

  test("suggests candidate vehicles from partial make-model details", () => {
    const songPro2025 = vehicle("vehicle_song_pro_2025");
    const songPro2024 = vehicle("vehicle_song_pro_2024", { year: 2024, vin: "1HGCM82633A004353" });
    const qin = vehicle("vehicle_qin", { model: "Qin L", trim: undefined, vin: "1HGCM82633A004354" });

    const suggestions = suggestVehiclesFromText("#byd SONG PRO", [songPro2025, songPro2024, qin]);

    expect(suggestions.map((suggestion) => suggestion.vehicleId)).toEqual([songPro2025._id, songPro2024._id]);
    expect(suggestions[0].matchedDetails).toContain("BYD");
    expect(suggestions[0].matchedDetails).toContain("Song Pro");
    expect(suggestions[0].missingDetails).toContain("year");
  });
});

function stock(
  id: string,
  make: string,
  model: string,
  overrides: Partial<{ year: number; status: string; isDeleted: boolean }> = {}
) {
  return { _id: id as Id<"vehicles">, year: 2023, make, model, status: "AVAILABLE", ...overrides };
}

const nano = stock("nano", "Dongfeng", "NanoBox");
const estar = stock("estar", "CHANJAN", "E STRA");
const sylphy = stock("sylphy", "Nesan", "selfy");
const netaV = stock("neta_v", "Neta", "V");
const kiaEv5 = stock("kia_ev5", "Kia", "EV5");
const weltEv5 = stock("welt_ev5", "WELTMASTER", "EV5");
const soul = stock("soul", "Kia", "Soul");
const all = [nano, estar, sylphy, netaV];

describe("findNamedVehicle", () => {
  test.each([
    ["نانو بوكس", nano],
    ["مرحبا النانو لسا موجودة؟", nano],
    ["nanobox available?", nano],
    ["Nano Box", nano],
    ["كم سعر الستار", estar],
    ["بدي استار", estar],
    ["e-star price", estar],
    ["السيلفي متوفرة؟", sylphy],
    ["Neta V", netaV],
    ["نيتا V", netaV],
    ["دونج فينج نانو بوكس ٢٠٢٣", nano],
    ["نانو موديل 23", nano],
  ])("%s", (text, expected) => {
    expect(findNamedVehicle(text, all)).toBe(expected._id);
  });

  test("two available cars of the named model are not linked", () => {
    expect(findNamedVehicle("النانو", [nano, stock("nano2", "Dongfeng", "Nano Box")])).toBeUndefined();
  });

  test("the one available car wins over a sold one", () => {
    const sold = stock("sold", "Dongfeng", "NanoBox", { status: "SOLD" });
    expect(findNamedVehicle("النانو", [sold, nano])).toBe(nano._id);
  });

  test.each(["SOLD", "RESERVED", "IN_INSPECTION", "IN_REPAIR", "SOURCING"])(
    "the only car, %s, is linked so the agent can say it is not available",
    (status) => {
      expect(findNamedVehicle("النانو", [stock("gone", "Dongfeng", "NanoBox", { status })])).toBe("gone");
    }
  );

  test("two unavailable cars are not linked", () => {
    const rows = ["SOLD", "RESERVED"].map((status) => stock(status, "Dongfeng", "NanoBox", { status }));
    expect(findNamedVehicle("النانو", rows)).toBeUndefined();
  });

  test("archived and deleted cars are not candidates", () => {
    expect(findNamedVehicle("النانو", [stock("a", "Dongfeng", "NanoBox", { status: "ARCHIVED" })])).toBeUndefined();
    expect(findNamedVehicle("النانو", [stock("d", "Dongfeng", "NanoBox", { isDeleted: true })])).toBeUndefined();
  });

  test.each([
    ["two models", "النانو ولا الستار"],
    ["two models joined by و", "النانو والسيلفي"],
    ["a make that disagrees", "تويوتا نانو"],
    ["a year that disagrees", "نانو 2021"],
    ["make only", "عندكم نيتا؟"],
    ["no car", "مرحبا كم السعر"],
    ["an ordinary word", "بني"],
    ["a word containing an alias", "نانوتكنولوجي"],
    ["a name containing the word ستار", "معك عبد الستار"],
    ["a risky word beside another car", "النانو ولا الصني"],
  ])("%s is no match", (_label, text) => {
    expect(findNamedVehicle(text, all)).toBeUndefined();
  });

  test.each([
    ["is it available?", stock("is", "Lexus", "IS")],
    ["سول عن السعر", soul],
    ["دفعة 500 دينار", stock("fiat", "Fiat", "500")],
    ["I live in the city", stock("city", "Honda", "City")],
  ])("the ordinary word in %s does not name a car", (text, car) => {
    expect(findNamedVehicle(text, [car])).toBeUndefined();
  });

  test("a risky name counts beside its make", () => {
    expect(findNamedVehicle("كيا سول", [soul])).toBe(soul._id);
    expect(findNamedVehicle("Honda City", [stock("city", "Honda", "City")])).toBe("city");
  });

  test("جيب meaning bring is not read as Jeep", () => {
    expect(findNamedVehicle("جيب النانو", all)).toBe(nano._id);
  });

  test("a shared model name is settled by the make", () => {
    expect(findNamedVehicle("EV5", [kiaEv5, weltEv5])).toBeUndefined();
    expect(findNamedVehicle("كيا EV5", [kiaEv5, weltEv5])).toBe(kiaEv5._id);
    expect(findNamedVehicle("كيا EV5", [weltEv5])).toBeUndefined();
  });
});

describe("names that are something else in a car chat", () => {
  test.each([
    "السيارة عليها نانو سيراميك؟",
    "عليها النانو السيراميك؟",
    "nano ceramic coating",
    "has nano coating?",
    "فيها نانو ceramic",
  ])("the coating in %s is not the NanoBox", (text) => {
    expect(findNamedVehicle(text, all)).toBeUndefined();
    expect(messageContradictsVehicle(text, sylphy)).toBe(false);
  });

  test("the NanoBox with a ceramic coating is still the NanoBox", () => {
    expect(findNamedVehicle("نانو بوكس عليها سيراميك", all)).toBe(nano._id);
  });

  test.each(["فندق 5 ستار", "تقييمها ٥ ستار", "فايف ستار", "five estar", "5 stars"])(
    "the rating in %s is not the E-Star",
    (text) => {
      expect(findNamedVehicle(text, all)).toBeUndefined();
      expect(messageContradictsVehicle(text, sylphy)).toBe(false);
    }
  );

  test.each(["2023 ستار", "٢٠٢٣ ستار", "موديل 23 ستار"])("the model year in %s still names the E-Star", (text) => {
    expect(findNamedVehicle(text, all)).toBe(estar._id);
  });
});

describe("a variant or sibling model is not the base car", () => {
  test.each([
    ["ايونيك 6", "Hyundai", "Ioniq"],
    ["BYD Seal 06", "BYD", "Seal"],
    ["BYD Seal U", "BYD", "Seal"],
    ["neta v 2", "Neta", "V"],
    ["Qin L", "BYD", "Qin"],
    ["byd qin plus", "BYD", "Qin"],
    ["bz 3 x", "Toyota", "bZ3"],
    ["بي زد 3 اكس", "Toyota", "bZ3"],
    ["ID4 crozz", "Volkswagen", "ID.4"],
    ["كورولا كروس", "Toyota", "Corolla"],
    ["رنج روفر سبورت", "Land Rover", "Range Rover"],
    ["نيتا V ولا U", "Neta", "V"],
    ["neta v or u", "Neta", "V"],
  ])("%s", (text, make, model) => {
    const car = stock("base", make, model);
    expect(findNamedVehicle(text, [car])).toBeUndefined();
    expect(messageContradictsVehicle(text, car)).toBe(true);
  });

  test.each(["is the nanobox in stock", "is the nanobox ok", "نانو بوكس متوفرة؟"])("%s still links", (text) => {
    expect(findNamedVehicle(text, all)).toBe(nano._id);
  });

  test("a longer name that is in stock is its own car", () => {
    const long = stock("qin_l", "BYD", "Qin L");
    expect(findNamedVehicle("byd qin l", [stock("qin", "BYD", "Qin"), long])).toBe(long._id);
  });
});

describe("a written year is read however it is joined", () => {
  test.each([
    "نانو موديل2022",
    "نانو 2022model",
    "نانو 2022م",
    "نانو ٢٠٢٢م",
    "نانو ل2022",
    "نانو ب2022",
    "نانو 22",
    "نانو ٢٢",
    "نانو موديل سنة 22",
  ])("%s is not the 2023 car", (text) => {
    expect(findNamedVehicle(text, all)).toBeUndefined();
    expect(messageContradictsVehicle(text, nano)).toBe(true);
  });

  test.each(["نانو موديل2023", "نانو 23"])("%s is the 2023 car", (text) => {
    expect(findNamedVehicle(text, all)).toBe(nano._id);
    expect(messageContradictsVehicle(text, nano)).toBe(false);
  });

  test("the digits of a model are not a year", () => {
    const peugeot = stock("p2008", "Peugeot", "2008", { year: 2020 });
    expect(findNamedVehicle("بيجو 2008 2020", [peugeot])).toBe(peugeot._id);
  });

  test("a staff model that starts with another make's name is kept whole", () => {
    const truck = stock("truck", "Dongfeng", "Mini Truck");
    expect(findNamedVehicle("mini truck", [truck])).toBe(truck._id);
    expect(findNamedVehicle("truck", [truck])).toBeUndefined();
  });
});

describe("a name, a selfie or a film is not a car", () => {
  test.each([
    "اسمي ستار",
    "ام ستار",
    "ابن ستار",
    "انا ستار",
    "ستار احمد معك",
    "ابعثلي سيلفي",
    "صورة سيلفي",
    "تظليل نانو",
    "حماية نانو",
    "عازل نانو",
    "نانو وسيراميك",
    "نانو كوتنج",
  ])("%s", (text) => {
    expect(findNamedVehicle(text, all)).toBeUndefined();
  });

  test.each([
    ["ستار متوفرة؟", estar],
    ["بكم الستار", estar],
  ])("%s", (text, car) => {
    expect(findNamedVehicle(text, all)).toBe(car._id);
  });

  test.each(["النانو ام الستار", "النانو متوفرة ام الستار"])("%s names two cars", (text) => {
    expect(findNamedVehicle(text, all)).toBeUndefined();
  });
});

describe("matchMessageVehicle", () => {
  test("uses the typed text only after the strict match, and only when given", () => {
    const qin = stock("qin", "BYD", "Qin L", { year: 2025 });
    expect(matchMessageVehicle({ text: "BYD Qin L 2025", typedText: "كم سعرها؟" }, [qin, nano])).toBe(qin._id);
    expect(matchMessageVehicle({ text: "نانو بوكس", typedText: "نانو بوكس" }, [qin, nano])).toBe(nano._id);
    expect(matchMessageVehicle({ text: "نانو بوكس" }, [qin, nano])).toBeUndefined();
    // The typed words name the other car: no link, and not the other car either.
    expect(matchMessageVehicle({ text: "BYD Qin L 2025 نانو", typedText: "نانو" }, [qin, nano])).toBeUndefined();
  });

  test.each([
    ["BYD Seal U 2023", "BYD", "Seal"],
    ["Hyundai Ioniq 6 2023", "Hyundai", "Ioniq"],
    ["BYD Qin L 2023", "BYD", "Qin"],
    ["BYD Seal 2023 ولا النانو", "BYD", "Seal"],
    ["عندي Dongfeng NanoBox 2023 بدي ابيعها", "Dongfeng", "NanoBox"],
  ])("a strict result that the typed %s contradicts is no link", (text, make, model) => {
    const cars = [stock("base", make, model), ...(model === "NanoBox" ? [] : [nano])];
    expect(matchMessageVehicle({ text, typedText: text }, cars)).toBeUndefined();
    // A comment, a caption and the backfill keep the strict match.
    expect(matchMessageVehicle({ text }, cars)).toBe("base");
  });

  test("a full name or a VIN alone still links", () => {
    const corolla = { ...stock("corolla", "Toyota", "Corolla"), vin: "JT2AE92E9J3137546" };
    for (const text of ["Toyota Corolla 2023", "JT2AE92E9J3137546", "VIN JT2AE92E9J3137546 كم سعرها"]) {
      expect(matchMessageVehicle({ text, typedText: text }, [corolla, nano])).toBe(corolla._id);
    }
    const chassis = "1HGCM2019XA004352";
    expect(matchMessageVehicle({ text: chassis, typedText: chassis }, [{ ...corolla, vin: chassis }])).toBe(corolla._id);
  });
});

describe("a car whose model field carries its trim", () => {
  test("the strict link stays when the typed words leave the trim out", () => {
    const xli = stock("xli", "Toyota", "Corolla XLI");
    const text = "Toyota Corolla 2023";
    expect(matchMessageVehicle({ text, typedText: text }, [xli, nano])).toBe(xli._id);
    expect(messageContradictsVehicle("كورولا متوفرة؟", stock("le", "Toyota", "Corolla LE"))).toBe(false);
  });

  test.each([
    ["كورولا متوفرة؟", "Toyota", "Corolla Cross"],
    ["BYD Qin متوفرة؟", "BYD", "Qin L"],
  ])("%s is still another car than the %s %s", (text, make, model) => {
    expect(messageContradictsVehicle(text, stock("base", make, model))).toBe(true);
  });
});

describe("a name outside the stock still counts against the linked car", () => {
  test.each([
    "BYD Tang متوفرة؟",
    "بي واي دي تانغ",
    "عندكم سونغ؟",
    "BYD Destroyer 05",
    "النانو ولا زيكر",
    "زيكر 007",
    "Zeekr X",
    "اكسبينج",
    "ديبال",
    "Avatr",
    "GAC Aion",
    "Li Auto",
    "فويا",
  ])("%s", (text) => {
    expect(messageContradictsVehicle(text, stock("qin", "BYD", "Qin L"))).toBe(true);
    expect(findNamedVehicle(text, all)).toBeUndefined();
  });

  test("an ion battery is not the Aion make", () => {
    expect(findNamedVehicle("بطارية النانو ليثيوم ايون؟", all)).toBe(nano._id);
  });
});

describe("words that turn a car's name into something else", () => {
  test.each(["سيراميك نانو", "طلاء نانو", "فيلم نانو", "نانو سيرامك", "خمس ستار", "ممكن سيلفي"])("%s", (text) => {
    expect(findNamedVehicle(text, all)).toBeUndefined();
  });

  test.each([
    "عندي نانو بوكس بدي ابيعها",
    "بدي ابدل النانو",
    "عندي نانو",
    "معي النانو",
    "عندي دونج فينج نانو",
    "النانو وبدي أبيعها",
    "sell my nanobox",
    "trade in nanobox",
  ])("the customer's own car in %s is not linked", (text) => {
    expect(findNamedVehicle(text, all)).toBeUndefined();
    expect(messageContradictsVehicle(text, nano)).toBe(true);
  });

  test.each(["النانو للبيع؟", "عندكم نانو؟"])("%s still links", (text) => {
    expect(findNamedVehicle(text, all)).toBe(nano._id);
  });

  test.each(["نيتا V ولا يو", "نيتا V ولا اكس"])("%s names two Neta models", (text) => {
    expect(findNamedVehicle(text, [netaV])).toBeUndefined();
    expect(messageContradictsVehicle(text, netaV)).toBe(true);
  });

  test.each([
    ["نيتا يو", "U"],
    ["نيتا اكس", "X"],
  ])("%s still links", (text, model) => {
    expect(findNamedVehicle(text, [stock("neta", "Neta", model)])).toBe("neta");
  });

  test("the letter names mean nothing without their make", () => {
    expect(findNamedVehicle("النانو يو", all)).toBe(nano._id);
    expect(findNamedVehicle("يو", [stock("neta", "Neta", "U")])).toBeUndefined();
    expect(findNamedVehicle("اكس", [stock("neta", "Neta", "X")])).toBeUndefined();
  });
});

describe("messageContradictsVehicle", () => {
  test.each([
    ["طيب والسيلفي؟", true],
    ["عندكم تويوتا؟", true],
    ["موديل 2021 موجود؟", true],
    ["النانو لسا موجودة؟", false],
    ["دونج فينج", false],
    ["موديل 2023؟", false],
    ["كم سعرها؟", false],
    ["دفعة 2000", false],
    ["is it available?", false],
  ])("%s", (text, expected) => {
    expect(messageContradictsVehicle(text, nano)).toBe(expected);
  });
});
