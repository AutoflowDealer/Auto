/**
 * SCRUM-1171 S2: the pasted Meta token on the ads settings page. It may live only in its input, and
 * the page says each refusal in its own words.
 */
import { beforeEach, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConvexError } from "convex/values";
import AdsSettingsPage from "@/app/(dashboard)/[orgId]/settings/ads/page";
import { META_ADS_MESSAGES } from "@/convex/ads/metaConnectionErrors";
import { META_ADS_NOT_AVAILABLE } from "@/convex/ads/metaPilot";
import { ar, connection, en,finish, heading, OFF, paste, PASTED, press, server, shown, toast, tokenField } from "@/test-utils/adsSettingsPage";

vi.mock("convex/react", async () => (await import("@/test-utils/adsSettingsPage")).convexReact);
vi.mock("@/components/ui/sonner", async () => ({ toast: (await import("@/test-utils/adsSettingsPage")).toast }));
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/ads" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: server.orgId }) }));
vi.mock("@/components/providers/LanguageProvider", async () => ({ useLanguage: (await import("@/test-utils/adsSettingsPage")).useLanguage }));

beforeEach(() => {
  server.reset();
  server.connection = OFF;
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

function openForm() {
  const page = render(<AdsSettingsPage />);
  press(en.SetAdsConnect);
  return page;
}
/** All that was logged. An error counts with its message, which JSON would leave out. */
const textOf = (logged: { mock: { calls: unknown[][] } }) => logged.mock.calls.flat().map(String).join("\n");
const refuse = (message: string) => {
  server.answer = async () => { throw new ConvexError(message); };
};

test("losing access closes the connect form and clears its field without sending", () => {
  const page = openForm();
  const field = tokenField();
  field.focus();
  paste();
  server.availability = false;
  page.rerender(<AdsSettingsPage />);
  expect(field.isConnected).toBe(false);
  expect(field.value).toBe("");
  expect(shown(en.SetAdsNotAvailable)).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  expect(server.sent).toEqual([]);
});

test("a connection read failure returns focus to the step through retry", async () => {
  const page = openForm();
  tokenField().focus();
  paste();
  server.availability = new ConvexError(META_ADS_MESSAGES.unexpected);
  page.rerender(<AdsSettingsPage />);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  screen.getByRole("button", { name: en.WorkRetry }).focus();
  server.availability = true;
  press(en.WorkRetry);
  await screen.findByText(en.SetAdsCheck);
  // The form can be on the page before its effect has moved the keyboard to its new title.
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
  expect(tokenField().value).toBe("");
  expect(server.sent).toEqual([]);
});

test("connecting opens the form: the six steps, an app of the same business among them", () => {
  openForm();
  expect(heading()).toBe(en.SetAdsConnect);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  expect(screen.getAllByRole("listitem")).toHaveLength(6);
  expect(shown(en.SetAdsStep4)).toBe(true);
  expect(screen.getByText("ads_read").tagName).toBe("BDI");
});

test("the field hides what is typed, asks the browser not to keep it, and offers no way to show it", () => {
  openForm();
  const field = tokenField();
  expect(field.type).toBe("password");
  // Browsers ignore "off" on a password field; this value keeps them from filling in a saved password.
  expect(field.getAttribute("autocomplete")).toBe("new-password");
  expect(field.getAttribute("spellcheck")).toBe("false");
  expect(field.dir).toBe("ltr");
  // A browser that sends a form by itself puts named fields in the address.
  expect(field.name).toBe("");
  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([en.SetAdsTitle, en.SetAdsCheck]);
});

test("the token goes to the server alone, with exactly the two keys, and is cleared on success", async () => {
  const logged = [
    vi.spyOn(console, "log"), vi.spyOn(console, "info"), vi.spyOn(console, "warn"), vi.spyOn(console, "error"), vi.spyOn(console, "debug"),
  ];
  server.answer = async () => {
    server.connection = connection({ accounts: [] });
    return { generation: 4, accountCount: 3 };
  };
  openForm();
  const field = tokenField();
  paste();
  expect(document.documentElement.outerHTML).not.toContain(PASTED);
  await finish(en.SetAdsCheck);

  expect(server.sent).toEqual([["ads/metaConnection:connect", { orgId: "org-a", token: PASTED }]]);
  expect(field.value).toBe("");
  expect(heading()).toBe(en.SetAdsPick);
  const kept = [
    document.documentElement.outerHTML, window.location.href, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }),
    document.cookie, JSON.stringify(window.history.state), JSON.stringify([toast.success.mock.calls, toast.error.mock.calls]),
    ...logged.map(textOf), JSON.stringify(server.asked),
  ];
  for (const place of kept) expect(place ?? "").not.toContain(PASTED);
});

test.each([
  ["tokenFormat", META_ADS_MESSAGES.tokenFormat, en.SetAdsTokenShape],
  ["tokenRejected", META_ADS_MESSAGES.tokenRejected, en.SetAdsTokenRefused],
  ["notReadOnly", META_ADS_MESSAGES.notReadOnly, en.SetAdsTokenCanChange],
  ["missingAdsRead", META_ADS_MESSAGES.missingAdsRead, en.SetAdsTokenCannotRead],
  ["metaUnavailable", META_ADS_MESSAGES.metaUnavailable, en.SetAdsOffline],
  ["stale", META_ADS_MESSAGES.stale, en.SetAdsStale],
  ["notConfigured", META_ADS_MESSAGES.notConfigured, en.SetAdsNotReady],
  ["not in the pilot", META_ADS_NOT_AVAILABLE, en.SetAdsNotAvailable],
  ["unexpected", META_ADS_MESSAGES.unexpected, en.SetAdsUnknown],
  ["a sentence nobody mapped", `Graph said no to ${PASTED}`, en.SetAdsUnknown],
])("refused (%s): our own sentence at the field, and the field is emptied", async (_name, said, words) => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  refuse(said);
  openForm();
  const field = tokenField();
  paste();
  await finish(en.SetAdsCheck);

  const alert = screen.getByRole("alert");
  expect(alert.textContent).toBe(words);
  expect(shown(said)).toBe(false);
  expect(tokenField()).toBe(field);
  expect(field.value).toBe("");
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(field.getAttribute("aria-describedby")?.split(" ")).toContain(alert.id);
  expect(document.activeElement).toBe(field);
  // The steps step aside for the field, and stay within reach.
  expect(shown(en.SetAdsStep1)).toBe(false);
  expect(shown(en.SetAdsSixSteps)).toBe(true);
  expect(textOf(logged)).not.toContain(said);
  expect(toast.error).not.toHaveBeenCalled();
});

test("a failure that is not a refusal shows the general sentence and nothing of what came", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  server.answer = async () => { throw new Error(`[CONVEX A(ads)] Uncaught TypeError: ${PASTED}`); };
  openForm();
  paste();
  await finish(en.SetAdsCheck);
  expect(textOf(logged)).not.toContain(PASTED);
  expect(screen.getByRole("alert").textContent).toBe(en.SetAdsUnknown);
  expect(document.documentElement.outerHTML).not.toContain(PASTED);
  expect(tokenField().value).toBe("");
});

test("an empty field is answered here, without asking the server", () => {
  openForm();
  paste("   ");
  press(en.SetAdsCheck);
  expect(screen.getByRole("alert").textContent).toBe(en.SetAdsNoToken);
  expect(document.activeElement).toBe(tokenField());
  expect(server.sent).toEqual([]);
});

test("with our server out of reach the token is not handed to the client, and reconnecting sends nothing by itself", async () => {
  // The closed socket shows only that our server was not reached, whatever the reason.
  expect(en.SetAdsNoServer).not.toContain("no internet");
  expect(ar.SetAdsNoServer).not.toContain("ما في اتصال بالإنترنت");
  server.online = false;
  const page = openForm();
  const field = tokenField();
  paste();
  await finish(en.SetAdsCheck);
  expect(server.sent).toEqual([]);
  expect(field.value).toBe("");
  expect(screen.getByRole("alert").textContent).toBe(en.SetAdsNoServer);
  expect(document.activeElement).toBe(field);

  server.online = true;
  page.rerender(<AdsSettingsPage />);
  expect(server.sent).toEqual([]);
  paste();
  await finish(en.SetAdsCheck);
  expect(server.sent).toEqual([["ads/metaConnection:connect", { orgId: "org-a", token: PASTED }]]);
});

test("while it is checked the button is busy, the field cannot change, and a second press sends nothing", async () => {
  const answer = server.hold();
  openForm();
  paste();
  press(en.SetAdsCheck);
  const busy = screen.getByRole("button", { name: en.SetAdsChecking });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("status").textContent).toBe(en.SetAdsChecking);
  expect(tokenField().readOnly).toBe(true);
  fireEvent.click(busy);
  fireEvent.submit(tokenField().form!);
  expect(server.sent).toHaveLength(1);
  server.connection = connection({ accounts: [] });
  await answer({ generation: 4, accountCount: 3 });
  expect(heading()).toBe(en.SetAdsPick);
});

test("going back empties the field, and a late answer does not pull the owner forward again", async () => {
  const answer = server.hold();
  openForm();
  const field = tokenField();
  paste();
  press(en.SetAdsCheck);
  press(en.SetAdsTitle);
  expect(field.value).toBe("");
  expect(heading()).toBe(en.SetAdsTitle);
  server.connection = connection({ accounts: [] });
  await answer({ generation: 4, accountCount: 3 });
  expect(heading()).toBe(en.SetAdsTitle);
});

test("another dealership starts from the beginning, without the token typed for the one before", () => {
  const page = openForm();
  const field = tokenField();
  paste();
  server.orgId = "org-b";
  page.rerender(<AdsSettingsPage />);
  expect(field.value).toBe("");
  expect(heading()).toBe(en.SetAdsTitle);
});

test("leaving the page empties the field, also when the browser keeps the page to come back to", () => {
  const page = openForm();
  const field = tokenField();
  paste();
  fireEvent(window, new Event("pagehide"));
  expect(field.value).toBe("");
  paste();
  page.unmount();
  expect(field.value).toBe("");
});
