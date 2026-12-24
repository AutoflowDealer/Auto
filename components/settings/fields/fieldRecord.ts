import type { Doc } from "@/convex/_generated/dataModel";

export type Field = Doc<"orgCustomFields">;
export type Kind = Field["entityType"];
export type FieldType = Field["fieldType"];

/** In the order the page shows them. */
export const KINDS = ["vehicle", "customer", "lead"] as const satisfies readonly Kind[];
export const TYPES = ["text", "number", "date", "select"] as const satisfies readonly FieldType[];

/** What a key starts with when the name has no Latin letter or digit to make one from. */
const NAMELESS_KEY = "field";

/**
 * The stored key of a new field: never empty, and different from the keys in `used`. Values are kept
 * by the field's id and nothing looks a field up by its key, but two fields should not share one.
 */
export function newFieldKey(name: string, used: readonly string[]): string {
  const words = name.toLowerCase().match(/[a-z0-9]+/g);
  const key = words?.join("_") ?? NAMELESS_KEY;
  if (!used.includes(key)) return key;
  let number = 2;
  while (used.includes(`${key}_${number}`)) number += 1;
  return `${key}_${number}`;
}

/** The choices typed one on each line, each once: a list cannot show an empty one, nor tell two alike apart. */
export const choicesIn = (text: string): string[] => [
  ...new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  ),
];

/** The page's one list: cars, then customers, then leads, each in its own order. */
export const inPageOrder = (fields: readonly Field[]): Field[] =>
  KINDS.flatMap((kind) => fields.filter((field) => field.entityType === kind));
