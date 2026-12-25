import { describe, it, expect } from "vitest";
import { VEHICLE_MAKES, normalizeMake, normalizeModel, makesMatch, modelsMatch } from "./vehicleCatalog";

describe("vehicleCatalog", () => {
  it("folds Arabic and Latin spellings to the same canonical make", () => {
    expect(normalizeMake("تويوتا")).toBe("Toyota");
    expect(normalizeMake(" toyota ")).toBe("Toyota");
    expect(normalizeMake("TOYOTA")).toBe("Toyota");
    expect(normalizeMake("هيوندا")).toBe("Hyundai");
    expect(normalizeMake("مرسيدس")).toBe("Mercedes-Benz");
    expect(normalizeMake("mercedes")).toBe("Mercedes-Benz");
    expect(normalizeMake("بمو")).toBe("BMW");
    expect(normalizeMake("vw")).toBe("Volkswagen");
    expect(normalizeMake("رنج روفر")).toBe("Land Rover");
  });

  it("normalizes hamza variants, final-ya variants, and the definite article", () => {
    expect(normalizeMake("أودي")).toBe("Audi");
    expect(normalizeMake("اودى")).toBe("Audi");
    expect(normalizeMake("إيسوزو")).toBe("Isuzu");
  });

  it("returns null for unknown makes instead of guessing", () => {
    expect(normalizeMake("Xyzmobile")).toBeNull();
    expect(normalizeMake("")).toBeNull();
    expect(normalizeMake(undefined)).toBeNull();
    expect(normalizeMake(null)).toBeNull();
  });

  it("makesMatch crosses scripts, and falls back to token equality for unknown makes", () => {
    expect(makesMatch("تويوتا", "TOYOTA")).toBe(true);
    expect(makesMatch("هيونداي", "Hyundai")).toBe(true);
    expect(makesMatch("Toyota", "Kia")).toBe(false);
    // Both unknown but identical after trimming/casing — still a match.
    expect(makesMatch("Faraday", " faraday ")).toBe(true);
    expect(makesMatch("Faraday", "Toyota")).toBe(false);
    expect(makesMatch(undefined, "Toyota")).toBe(false);
  });

  it("folds Arabic model spellings to the canonical model", () => {
    expect(normalizeModel("كامري")).toBe("Camry");
    expect(normalizeModel("النترا")).toBe("Elantra");
    expect(normalizeModel("الانترا")).toBe("Elantra");
    expect(normalizeModel("لاندكروزر")).toBe("Land Cruiser");
    expect(modelsMatch("كامري", "Camry")).toBe(true);
    expect(modelsMatch("Camry", "camry ")).toBe(true);
    expect(modelsMatch("Camry", "Corolla")).toBe(false);
  });

  it("keeps unknown models comparable to themselves via token folding", () => {
    expect(modelsMatch("Some Rare Trim", "some  rare trim")).toBe(true);
    expect(modelsMatch("Some Rare Trim", "Another Trim")).toBe(false);
    expect(modelsMatch(undefined, "Camry")).toBe(false);
  });

  it("has unique canonical make names", () => {
    const names = VEHICLE_MAKES.map((make) => make.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("vehicleCatalog: electric cars sold in this market", () => {
  it.each([
    ["شانجان", "Changan"],
    ["CHANJAN", "Changan"],
    ["دونج فينج", "Dongfeng"],
    ["Nesan", "Nissan"],
    ["نيتا", "Neta"],
    ["ليب موتور", "Leapmotor"],
    ["WELTMASTER", "Weltmeister"],
    ["arcfox", "ARCFOX"],
    ["jm", "JM"],
  ])("folds the make %s into %s", (input, make) => {
    expect(normalizeMake(input)).toBe(make);
  });

  it.each([
    ["نانو بوكس", "NanoBox"],
    ["النانو", "NanoBox"],
    ["Nano Box", "NanoBox"],
    ["ستار", "E-Star"],
    ["استار", "E-Star"],
    ["E star", "E-Star"],
    ["E STRA", "E-Star"],
    ["Benni", "E-Star"],
    ["سيلفي", "Sylphy"],
    ["selfy", "Sylphy"],
    ["سيجال", "Seagull"],
  ])("folds the model %s into %s", (input, model) => {
    expect(normalizeModel(input)).toBe(model);
  });

  it.each([
    ["زيكر", "Zeekr"],
    ["لي اوتو", "Li Auto"],
    ["جي ايه سي ايون", "Aion"],
  ])("folds the newer make %s into %s", (input, make) => {
    expect(normalizeMake(input)).toBe(make);
  });

  it.each([
    ["تانغ", "Tang"],
    ["سونغ", "Song"],
    ["سونغ بلس", "Song Plus"],
    ["ديستروير 05", "Destroyer 05"],
  ])("folds the BYD model %s into %s", (input, model) => {
    expect(normalizeModel(input)).toBe(model);
  });

  it.each(["ايون", "يو", "اكس"])("does not make %s a make or a model on its own", (word) => {
    expect(normalizeMake(word)).toBeNull();
    expect(normalizeModel(word)).toBe(word);
  });

  it.each(["بني", "بيني", "سلفي"])("leaves the ordinary word %s unrecognised", (word) => {
    expect(normalizeModel(word)).toBe(word);
  });
});
