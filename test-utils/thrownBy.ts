/** The error data a call refuses with, or `"ACCEPTED"`. */
export async function thrownBy(call: Promise<unknown>): Promise<unknown> {
  try {
    await call;
  } catch (error) {
    return (error as { data?: unknown }).data;
  }
  return "ACCEPTED";
}
