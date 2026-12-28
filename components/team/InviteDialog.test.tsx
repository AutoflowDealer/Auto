/** SCRUM-1207: adding someone. One press adds one person; a full team is said before any field. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TeamPage from "@/app/(dashboard)/[orgId]/team/page";
import {
  as, change, dialog, isClosed, khaled, pageText, plain, press, refuses, seats, server, SERVER_SAYS_NO, startAgain, words,
} from "./__fixtures__/teamKit";

vi.mock("convex/react", async () => (await import("./__fixtures__/teamKit")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/teamKit")).navigation);
vi.mock("@/components/providers/OrgProvider", async () => (await import("./__fixtures__/teamKit")).org);
vi.mock("@/components/providers/LanguageProvider", async () => (await import("./__fixtures__/teamKit")).language);
vi.mock("@/components/ui/sonner", async () => (await import("./__fixtures__/teamKit")).sonner);

beforeEach(() => {
  startAgain();
  server.answers["memberships:checkEmailExists"] = async () => ({ exists: false });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const field = (label: string) => dialog().getByLabelText<HTMLInputElement>(label);
const write = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const choose = (name: string) => fireEvent.click(dialog().getByRole("radio", { name }));
const open = () => {
  render(<TeamPage />);
  press(words.CrewAdd);
};
const fillIn = () => {
  write(words.CrewNewEmail, " lina@example.test ");
  write(words.CrewNewFirst, "Lina");
  write(words.CrewNewLast, "Aziz");
  choose("Sales");
};
const added = () => server.sent.filter(([name]) => name === "memberships:createAccount");
const one = [
  "memberships:createAccount",
  { orgId: "org-a", firstName: "Lina", lastName: "Aziz", email: "lina@example.test", roleId: "r-sales" },
];

test("pressing twice adds one person", async () => {
  open();
  fillIn();
  const ok = dialog().getByRole<HTMLButtonElement>("button", { name: words.CrewNewOk });
  await act(async () => {
    ok.click();
    ok.click();
  });
  await isClosed();
  expect(added()).toEqual([one]);
  // By the address: a login that exists keeps its own name, and the look-up may not have answered yet.
  expect(server.said.map(plain)).toEqual(["lina@example.test is on the team now."]);
});

test("what is missing is said beside each field, no role is chosen beforehand, and nothing is sent", async () => {
  open();
  expect(dialog().getAllByRole<HTMLInputElement>("radio").some((radio) => radio.checked)).toBe(false);
  press(words.CrewNewOk, dialog());
  await waitFor(() => expect(pageText()).toContain(words.CrewNewEmailNeed));
  for (const need of [words.CrewNewFirstNeed, words.CrewNewLastNeed, words.CrewRoleNeed]) expect(pageText()).toContain(need);
  write(words.CrewNewEmail, "lina@example");
  press(words.CrewNewOk, dialog());
  await waitFor(() => expect(field(words.CrewNewEmail).getAttribute("aria-invalid")).toBe("true"));
  expect(added()).toEqual([]);
});

test.each([
  ["Could not create the account: This user is already a member of this organization.", words.CrewRefMember],
  ["raw: You have reached the user limit on your current plan (3).", words.CrewRefFull],
  ["An invitation is already pending for this email. Delete it first if you want to recreate.", words.CrewRefPending],
  // The account is saved before its setup link is sent, so an unknown failure proves nothing.
  ["raw words of another service", words.CrewNewUnsure],
])("a refusal stays, in our words, with everything typed: %s", async (said, ours) => {
  server.answers["memberships:createAccount"] = refuses(said);
  open();
  fillIn();
  press(words.CrewNewOk, dialog());
  await waitFor(() => expect(dialog().getByRole("alert").textContent).toBe(ours));
  expect(field(words.CrewNewFirst).value).toBe("Lina");
  expect(field(words.CrewNewEmail).value).toBe(" lina@example.test ");
  expect(dialog().getByRole<HTMLInputElement>("radio", { name: "Sales" }).checked).toBe(true);
  expect(pageText()).not.toMatch(/raw|Could not create/);
});

test("an answer that never came says the person may have been added, and a refusal by code does not", async () => {
  server.answers["memberships:createAccount"] = async () => Promise.reject(new Error("raw: connection lost"));
  open();
  fillIn();
  press(words.CrewNewOk, dialog());
  await waitFor(() => expect(dialog().getByRole("alert").textContent).toBe(words.CrewNewUnsure));
  server.answers["memberships:createAccount"] = refuses(SERVER_SAYS_NO);
  press(words.CrewNewOk, dialog());
  await waitFor(() => expect(dialog().getByRole("alert").textContent).toBe(words.CrewRefAllowed));
});

test("a full team is said before any field, with the way to a bigger plan for an owner", async () => {
  seats(3, 3);
  open();
  expect(dialog().getByRole("heading").textContent).toBe(words.CrewNewFull);
  expect(dialog().queryByRole("textbox")).toBeNull();
  expect(dialog().getByRole("link", { name: words.CrewBigger })).toBeTruthy();
  cleanup();
  as(khaled);
  open();
  expect(dialog().queryByRole("link")).toBeNull();
  expect(plain(screen.getByRole("dialog").textContent)).toContain(words.CrewFullAsk);
});

test("a team that fills up while someone types keeps what was typed, and says it", async () => {
  open();
  write(words.CrewNewFirst, "Lina");
  await change({ "subscriptions:getUsageStats": { vehicleCount: 1, maxVehicles: 50, memberCount: 10, maxUsers: 10 } });
  expect(field(words.CrewNewFirst).value).toBe("Lina");
  expect(pageText()).toContain(words.CrewNewFilled);
});

test("a manager is offered no role they could not give", () => {
  as(khaled);
  open();
  expect(dialog().getAllByRole("radio").map((radio) => plain(radio.closest("label")?.textContent))).toEqual(["Owner", "Manager"]);
  // A ready Sales role holds rights to ask for approvals that a ready Manager role does not. Someone else who
  // holds them could give it, so the page does not say that only an owner can.
  expect(pageText()).toContain("You cannot give these: Dealer principal, Sales, Cashier.");
  expect(pageText()).not.toContain("Only an owner");
});

test("the window closes when adding people is no longer allowed, and does not come back by itself", async () => {
  as(khaled);
  open();
  as(khaled, ["view:users"]);
  await change({});
  await isClosed();
  expect(pageText()).toContain(words.CrewViewOnly);
  as(khaled);
  await change({});
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("an address that has a login fills the names, but not over a typed one, nor for an address since changed", async () => {
  vi.useFakeTimers();
  const answers: ((login: object) => void)[] = [];
  server.answers["memberships:checkEmailExists"] = () => new Promise((resolve) => answers.push(resolve));
  open();
  const wait = () => act(async () => vi.advanceTimersByTime(700));
  const answer = (at: number, login: object) => act(async () => answers[at](login));
  write(words.CrewNewEmail, "old@example.test");
  await wait();
  write(words.CrewNewEmail, "lina@example.test");
  await answer(0, { exists: true, firstName: "Wrong", lastName: "Person" });
  expect(field(words.CrewNewFirst).value).toBe("");
  write(words.CrewNewFirst, "Leen");
  await wait();
  await answer(1, { exists: true, firstName: "Lina", lastName: "Aziz" });
  expect(field(words.CrewNewFirst).value).toBe("Leen");
  expect(field(words.CrewNewLast).value).toBe("Aziz");
  expect(pageText()).toContain(words.CrewNewKnown);
});

test("names filled in for one address go when the address changes, and typed ones stay", async () => {
  vi.useFakeTimers();
  server.answers["memberships:checkEmailExists"] = async ({ email }) =>
    email === "lina@example.test" ? { exists: true, firstName: "Lina", lastName: "Aziz" } : { exists: false };
  open();
  choose("Sales");
  const lookUp = async (email: string) => {
    write(words.CrewNewEmail, email);
    await act(async () => vi.advanceTimersByTime(700));
  };
  await lookUp("lina@example.test");
  expect(field(words.CrewNewFirst).value).toBe("Lina");
  write(words.CrewNewFirst, "Leen");
  write(words.CrewNewEmail, "omar@example.test");
  expect(field(words.CrewNewFirst).value).toBe("Leen");
  expect(field(words.CrewNewLast).value).toBe("");
  expect(pageText()).not.toContain(words.CrewNewKnown);
  await act(async () => press(words.CrewNewOk, dialog()));
  expect(pageText()).toContain(words.CrewNewLastNeed);
  expect(added()).toEqual([]);
});

test("a filled-in name that was cleared stays empty", async () => {
  vi.useFakeTimers();
  server.answers["memberships:checkEmailExists"] = async () => ({ exists: true, firstName: "Lina", lastName: "Aziz" });
  open();
  write(words.CrewNewEmail, "lina@example.test");
  await act(async () => vi.advanceTimersByTime(700));
  write(words.CrewNewFirst, "");
  expect(field(words.CrewNewFirst).value).toBe("");
  expect(field(words.CrewNewLast).value).toBe("Aziz");
});

test.each([
  ["slow", undefined],
  ["failed", new Error("raw server words")],
])("a %s answer about the seats stops nobody from being added", async (_, answer) => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  server.rows["subscriptions:getUsageStats"] = answer;
  open();
  fillIn();
  press(words.CrewNewOk, dialog());
  await isClosed();
  expect(added()).toEqual([one]);
});

test("a full team that is learned after the window opened is said there, and the keyboard stays in it", async () => {
  server.rows["subscriptions:getUsageStats"] = undefined;
  open();
  expect(field(words.CrewNewEmail)).toBeTruthy();
  await change({ "subscriptions:getUsageStats": { vehicleCount: 1, maxVehicles: 50, memberCount: 3, maxUsers: 3 } });
  expect(dialog().getByRole("heading").textContent).toBe(words.CrewNewFull);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
});

test("a login that exists keeps its own name, so the result names the address and not the typed name", async () => {
  vi.useFakeTimers();
  server.answers["memberships:checkEmailExists"] = async () => ({ exists: true, firstName: "Leen", lastName: "Aziz" });
  open();
  fillIn();
  await act(async () => vi.advanceTimersByTime(700));
  await act(async () => press(words.CrewNewOk));
  expect(added()).toEqual([one]);
  expect(server.said.map(plain)).toEqual(["lina@example.test is on the team now."]);
});
