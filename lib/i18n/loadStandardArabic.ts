/** The Standard Arabic texts, as their own chunk: only someone who chooses them downloads them. */
export async function loadStandardArabic(): Promise<Readonly<Record<string, string>>> {
  const { standardArabic } = await import("./standardArabic");
  return standardArabic;
}
