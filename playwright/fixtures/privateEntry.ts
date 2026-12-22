import type { Locator } from "@playwright/test";

/**
 * Types a sign-in value so that it stays out of test reports. Use it instead of the locator's own
 * input methods for anything that identifies or authenticates an account. Sends ordinary key events,
 * one character at a time, over a Chromium DevTools session, so the page reacts as it does to typing.
 */
export async function enterPrivately(field: Locator, value: string): Promise<void> {
  await field.selectText();
  await field.focus();
  const session = await field.page().context().newCDPSession(field.page());
  try {
    for (const char of value) {
      await session.send("Input.dispatchKeyEvent", { type: "keyDown", key: char, text: char });
      await session.send("Input.dispatchKeyEvent", { type: "keyUp", key: char });
    }
  } finally {
    await session.detach();
  }
}
