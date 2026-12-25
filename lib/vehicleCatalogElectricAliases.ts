/**
 * Arabic and staff spellings of the electric cars sold in this market, folded
 * to the catalogue's model name. "بني" (brown), "بيني" (between me) and "سلفي"
 * (salafi) are ordinary words and are deliberately not aliases.
 */
import type { CanonicalMake } from "./vehicleCatalog";

export const ELECTRIC_MODEL_ALIASES: Record<string, string> = {
  "benni": "E-Star",
  "benni estar": "E-Star",
  "benni e star": "E-Star",
  "estar": "E-Star",
  "e star": "E-Star",
  "e stra": "E-Star",
  "ستار": "E-Star",
  "استار": "E-Star",
  "nano": "NanoBox",
  "nano box": "NanoBox",
  "نانو": "NanoBox",
  "نانو بوكس": "NanoBox",
  "selfy": "Sylphy",
  "silphy": "Sylphy",
  "سيلفي": "Sylphy",
  "نيتا يو": "U",
  "نيتا اكس": "X",
  "تي 03": "T03",
  "بي زد 3": "bZ3",
  "bz 3": "bZ3",
  "بي زد 4 اكس": "bZ4X",
  "bz 4x": "bZ4X",
  "انسينو": "Encino",
  "اي في 5": "EV5",
  "اي في 3": "EV3",
  "يوان بلس": "Yuan Plus",
  "سيليون 5": "Sealion 5",
  "سيجال": "Seagull",
  "سيغال": "Seagull",
  "dolphin mini": "Seagull",
  "تانغ": "Tang",
  "تانج": "Tang",
  "سونغ": "Song",
  "سونج": "Song",
  "سونغ بلس": "Song Plus",
  "سونج بلس": "Song Plus",
  "ديستروير 05": "Destroyer 05",
  "دستروير 05": "Destroyer 05",
};

/** Electric makes a customer may name; a make listed without models still counts against another car. */
export const ELECTRIC_MAKES: CanonicalMake[] = [
  { name: "Zeekr", aliases: ["زيكر", "زيكير"], popularModels: ["001", "007", "X"] },
  { name: "Xpeng", aliases: ["اكسبينج", "اكسبنغ", "اكس بنج"], popularModels: [] },
  { name: "Deepal", aliases: ["ديبال"], popularModels: [] },
  { name: "Avatr", aliases: ["افاتر"], popularModels: [] },
  // "ايون" alone is a battery ion, so the make needs "GAC" in Arabic.
  { name: "Aion", aliases: ["gac aion", "جي ايه سي ايون", "غاك ايون"], popularModels: [] },
  { name: "Li Auto", aliases: ["لي اوتو"], popularModels: [] },
  { name: "Voyah", aliases: ["فويا", "فوياه"], popularModels: [] },
];
