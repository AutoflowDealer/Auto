/**
 * SCRUM-1207: the windows on one person's page. One press sends one change, a refusal stays with what
 * was typed, and a value that changed meanwhile is not overwritten without telling.
 */
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import MemberRoute from "@/app/(dashboard)/[orgId]/team/[membershipId]/page";
import { dictionaries } from "@/lib/i18n/dictionaries";
import {
  as, change, dialog, fill, held, isClosed, khaled, openRow, pageText, person, plain, press, pressAgain, rami, refuses, removal, roles, samer,
  server, SERVER_SAYS_NO, startAgain, team, words,
} from "./__fixtures__/teamKit";

vi.mock("convex/react", async () => (await import("./__fixtures__/teamKit")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/teamKit")).navigation);
vi.mock("@/components/providers/OrgProvider", async () => (await import("./__fixtures__/teamKit")).org);
vi.mock("@/components/providers/LanguageProvider", async () => (await import("./__fixtures__/teamKit")).language);
vi.mock("@/components/ui/sonner", async () => (await import("./__fixtures__/teamKit")).sonner);

beforeEach(startAgain);
afterEach(cleanup);

const open = async (who: { _id: string }, row: string | null, opener: string) => {
  const params = Promise.resolve({ membershipId: who._id });
  await act(async () => {
    render(
      <Suspense fallback={null}>
        <MemberRoute params={params} />
      </Suspense>,
    );
  });
  if (row) openRow(row);
  press(opener);
};
const openRole = (who = samer) => open(who, words.CrewRole, words.CrewRoleChange);
const openRate = (who = samer) => open(who, words.CrewRate, words.CrewRateChange);
const openRemove = (who = samer) => open(who, null, words.CrewRemove);
const openHand = (who = khaled) => open(who, words.CrewHand, words.CrewHandOpen);
const choices = () => dialog().queryAllByRole("radio").map((one) => plain(one.closest("label")?.textContent));
const choose = (name: string) => fireEvent.click(dialog().getByRole("radio", { name }));
const type = (text: string) => fireEvent.change(dialog().getByRole("textbox"), { target: { value: text } });
/** Two presses before the page can answer the first. */
const pressTwice = async (name: string) => {
  const ok = dialog().getByRole<HTMLButtonElement>("button", { name });
  await act(async () => {
    ok.click();
    ok.click();
  });
};
const alert = () => dialog().getByRole("alert").textContent;

const roleSent = (newRoleId: string) => ["memberships:updateRole", { orgId: "org-a", membershipId: "m-samer", newRoleId }];
const rateSent = (commissionRate: number) => [
  "memberships:updateCommissionRate",
  { orgId: "org-a", membershipId: "m-samer", commissionRate },
];
const teamWith = (samerNow: object) => ({ "memberships:list": [rami, khaled, { ...samer, ...samerNow }] });

describe("the role", () => {
  test("pressing twice sends one change, and the window names the person and the role now", async () => {
    const answer = held();
    server.answers["memberships:updateRole"] = answer.answer;
    await openRole();
    expect(plain(dialog().getByRole("heading").textContent)).toBe("Change the role of Samer Nasser");
    expect(plain(screen.getByRole("dialog").textContent)).toContain("Role now Sales");
    choose("Manager");
    await pressTwice(words.CrewRoleChange);
    expect(server.sent).toEqual([roleSent("r-manager")]);
    await answer.give();
    await isClosed();
    expect(server.said.map(plain)).toEqual(["Samer Nasser: the role is now Manager."]);
  });

  test("a manager is offered only roles whose permissions they hold, and never the owner's", async () => {
    as(khaled);
    await openRole();
    expect(choices()).toEqual(["Owner", "Manager"]);
    cleanup();
    as(rami);
    await openRole();
    expect(choices()).toEqual(["Dealer principal", "Owner", "Manager", "Cashier"]);
  });

  test("nothing is chosen beforehand, and nothing is sent without a choice", async () => {
    await openRole();
    press(words.CrewRoleChange, dialog());
    await waitFor(() => expect(plain(screen.getByRole("dialog").textContent)).toContain(words.CrewRoleNeed));
    expect(server.sent).toEqual([]);
  });

  test("a role changed meanwhile is told on the press, and only a second press replaces it", async () => {
    await openRole();
    choose("Manager");
    await change(teamWith({ roleId: "r-cashier", roleName: "Cashier" }));
    press(words.CrewRoleChange, dialog());
    await waitFor(() => expect(plain(alert())).toBe(plain(fill(words.CrewRoleElsewhere, { now: "Cashier" }))));
    expect(server.sent).toEqual([]);
    await pressAgain(words.CrewRoleChange);
    await isClosed();
    expect(server.sent).toEqual([roleSent("r-manager")]);
  });

  test("a role someone else changed during the answer is told afterwards", async () => {
    const answer = held();
    server.answers["memberships:updateRole"] = answer.answer;
    await openRole();
    choose("Manager");
    press(words.CrewRoleChange, dialog());
    await change(teamWith({ roleId: "r-manager", roleName: "MANAGER" }));
    // Their own choice arrived before the answer: it is no reason to ask for a choice.
    expect(pageText()).not.toContain(words.CrewRoleNeed);
    await change(teamWith({ roleId: "r-cashier", roleName: "Cashier" }));
    await answer.give();
    await isClosed();
    expect(server.said.map(plain)).toEqual([plain(fill(words.CrewAlsoChanged, { now: "Cashier" }))]);
  });

  test("the owner's role warns what an owner can do", async () => {
    await openRole();
    expect(pageText()).not.toContain(words.CrewRoleOwner);
    choose("Dealer principal");
    expect(pageText()).toContain(words.CrewRoleOwner);
  });

  test("a role only called OWNER says what it allows, and not what an owner can do", async () => {
    // No mark, and too few permissions: the server gives it as any other role, and so may a manager.
    server.rows["roles:list"] = [{ ...roles.falseOwner, isSystemOwnerRole: undefined }, roles.manager, roles.sales];
    as(khaled);
    await openRole();
    choose("Owner");
    expect(pageText()).not.toContain(words.CrewRoleOwner);
    expect(plain(dialog().getByRole("status").textContent)).toContain(plain(words.CrewRoleLoses.replace("{list}", "")));
  });

  test.each([
    [SERVER_SAYS_NO, words.CrewRefAllowed],
    ["Cannot demote the last owner of the organization.", words.CrewRefLastOwner],
    ["You cannot grant permissions you do not hold: raw", words.CrewRefGrant],
    ["Something raw the page does not know", words.CrewRefNo],
  ])("a refusal stays in the window in our words, with the choice kept: %o", async (said, ours) => {
    server.answers["memberships:updateRole"] = refuses(said);
    await openRole();
    choose("Manager");
    press(words.CrewRoleChange, dialog());
    await waitFor(() => expect(alert()).toBe(ours));
    expect(dialog().getByRole<HTMLInputElement>("radio", { name: "Manager" }).checked).toBe(true);
    expect(pageText()).not.toMatch(/raw|Forbidden/);
    expect(server.said).toEqual([]);
  });
});

describe("the rate", () => {
  test.each([
    ["", words.CrewRateEmpty],
    ["   ", words.CrewRateEmpty],
    ["-1", words.CrewRateBad],
    ["100.5", words.CrewRateBad],
    ["five", words.CrewRateBad],
    ["NaN", words.CrewRateBad],
    ["1.12345678", words.CrewRatePrecise],
  ])("%o is refused in words and never sent", async (text, ours) => {
    await openRate();
    type(text);
    press(words.CrewRateSave, dialog());
    await waitFor(() => expect(plain(screen.getByRole("dialog").textContent)).toContain(ours));
    expect(dialog().getByRole<HTMLInputElement>("textbox").value).toBe(text);
    expect(server.sent).toEqual([]);
  });

  test.each([["0", 0], ["100", 100], ["12.5", 12.5], ["٧", 7]])("%s is sent as %d", async (text, rate) => {
    await openRate();
    type(text);
    await pressTwice(words.CrewRateSave);
    await isClosed();
    expect(server.sent).toEqual([rateSent(rate)]);
  });

  test("a rate left as it is sends nothing", async () => {
    await openRate();
    press(words.CrewRateSave, dialog());
    await isClosed();
    expect(server.sent).toEqual([]);
  });

  test("a rate changed meanwhile is told on the press, and what was typed stays", async () => {
    await openRate();
    type("8");
    await change(teamWith({ commissionRate: 6 }));
    press(words.CrewRateSave, dialog());
    await waitFor(() => expect(plain(alert())).toBe(fill(words.CrewRateElsewhere, { now: "6%" })));
    expect(server.sent).toEqual([]);
    expect(dialog().getByRole<HTMLInputElement>("textbox").value).toBe("8");
    // It changes once more: the second press still shows it first.
    await change(teamWith({ commissionRate: 7 }));
    await pressAgain(words.CrewRateSave);
    await waitFor(() => expect(plain(alert())).toBe(fill(words.CrewRateElsewhere, { now: "7%" })));
    expect(server.sent).toEqual([]);
    await pressAgain(words.CrewRateSave);
    await isClosed();
    expect(server.sent).toEqual([rateSent(8)]);
  });

  test("a rate someone else changed during the answer is told afterwards", async () => {
    const answer = held();
    server.answers["memberships:updateCommissionRate"] = answer.answer;
    await openRate();
    type("8");
    press(words.CrewRateSave, dialog());
    await change(teamWith({ commissionRate: 9 }));
    await answer.give();
    await isClosed();
    expect(server.said.map(plain)).toEqual([fill(words.CrewAlsoChanged, { now: "9%" })]);
  });

  test("an answer that never came is not called refused", async () => {
    server.answers["memberships:updateCommissionRate"] = async () => Promise.reject(new Error("raw: connection lost"));
    await openRate();
    type("8");
    press(words.CrewRateSave, dialog());
    await waitFor(() => expect(alert()).toBe(words.CrewRefUnsure));
    expect(dialog().getByRole<HTMLInputElement>("textbox").value).toBe("8");
  });
});

describe("removing", () => {
  test("pressing twice removes once, after saying what cannot be undone", async () => {
    await openRemove();
    expect(plain(dialog().getByRole("heading").textContent)).toBe("Remove Samer Nasser from the team?");
    for (const line of [words.CrewRemoveAccess, words.CrewRemoveWork, words.CrewRemoveLogin, words.CrewRemoveUndo])
      expect(pageText()).toContain(line);
    await pressTwice(words.CrewRemoveOk);
    await isClosed();
    expect(server.sent).toEqual([["memberships:remove", { orgId: "org-a", membershipId: "m-samer" }]]);
  });

  // The job decides about the login when it runs, whatever the answer said before: until then nothing is said about it.
  test.each([
    ["en", removal(true), "Samer Nasser can no longer open this dealership."],
    ["en", removal(true, "RETRYING"), "Samer Nasser can no longer open this dealership."],
    ["en", removal(false), "Samer Nasser can no longer open this dealership."],
    ["en", removal(true, "SUCCEEDED"), "Samer Nasser was removed from the team."],
    ["ar", removal(true), "Samer Nasser ما عاد يقدر يفتح هالمعرض."],
    ["ar", removal(true, "RETRYING"), "Samer Nasser ما عاد يقدر يفتح هالمعرض."],
    ["ar", removal(false), "Samer Nasser ما عاد يقدر يفتح هالمعرض."],
    ["ar", removal(true, "SUCCEEDED"), "Samer Nasser انشال من الفريق."],
  ] as const)("the result says no more than what has ended: %s, %o", async (locale, answer, ours) => {
    server.locale = locale;
    server.answers["memberships:remove"] = async () => answer;
    await open(samer, null, dictionaries[locale].CrewRemove);
    press(dictionaries[locale].CrewRemoveOk, dialog());
    await isClosed();
    expect(server.said.map(plain)).toEqual([ours]);
  });

  test("a manager who removes themselves is told it is their own access", async () => {
    as(khaled);
    await openRemove(khaled);
    expect(dialog().getByRole("heading").textContent).toBe(words.CrewRemoveTitleSelf);
    expect(pageText()).toContain(words.CrewRemoveAccessSelf);
    // Every line speaks to them, not about someone else.
    expect(dialog().getByRole("list").textContent).not.toMatch(/\b(they|their|them)\b/i);
  });

  test.each([
    ["Cannot remove the last owner of the organization.", words.CrewRefLastOwner],
    ["This member has an outstanding opening commission raw", words.CrewRefDebt],
    ["Membership removal is already in progress.", words.CrewRefLeaving],
  ])("a refusal says why in our words: %s", async (said, ours) => {
    server.answers["memberships:remove"] = refuses(said);
    await openRemove();
    press(words.CrewRemoveOk, dialog());
    await waitFor(() => expect(alert()).toBe(ours));
  });
});

describe("handing over ownership", () => {
  test("asks which role is left for the owner, chooses none, and sends both together once", async () => {
    await openHand();
    expect(choices()).toEqual(["Owner", "Manager", "Sales", "Cashier"]);
    expect(dialog().getAllByRole<HTMLInputElement>("radio").some((one) => one.checked)).toBe(false);
    expect(pageText()).toContain(words.CrewHandLose);
    press(words.CrewHandOpen, dialog());
    await waitFor(() => expect(plain(screen.getByRole("dialog").textContent)).toContain(words.CrewHandNeed));
    expect(server.sent).toEqual([]);
    choose("Sales");
    await pressTwice(words.CrewHandOpen);
    await isClosed();
    expect(server.sent).toEqual([
      ["memberships:transferOwnership", { orgId: "org-a", targetMembershipId: "m-khaled", currentOwnerNewRoleId: "r-sales" }],
    ]);
  });

  test("an owner's role from before the server marked them is not a role to go on with", async () => {
    // The server still takes it as an owner's, by its name and its permissions, and refuses it here.
    server.rows["roles:list"] = [{ ...roles.principal, name: "OWNER", isSystemOwnerRole: undefined }, roles.manager, roles.sales];
    await openHand();
    expect(choices()).toEqual(["Manager", "Sales"]);
  });

  test("a support session is told it cannot", async () => {
    server.answers["memberships:transferOwnership"] = refuses("Impersonation sessions cannot transfer ownership.");
    await openHand();
    choose("Manager");
    press(words.CrewHandOpen, dialog());
    await waitFor(() => expect(alert()).toBe(words.CrewRefSupport));
  });
});

describe("an action that stops being offered while its window is open", () => {
  /** Reads the caller's permissions again, as the live query does. */
  const nowI = (me: typeof rami, permissions?: string[]) => {
    as(me, permissions);
    return change({});
  };

  test.each([
    ["role", openRole],
    ["rate", openRate],
    ["removal", openRemove],
  ])("the %s window closes, the page says why, and it does not come back by itself", async (_, openIt) => {
    as(khaled);
    await openIt(samer);
    await nowI(khaled, ["view:users"]);
    await isClosed();
    expect(screen.getByRole("alert").textContent).toBe(words.CrewRefAllowed);
    await nowI(khaled);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(server.sent).toEqual([]);
  });

  test.each([
    ["role", openRole, "Samer Nasser"],
    ["rate", openRate, "Samer Nasser"],
    ["removal", openRemove, "Samer Nasser"],
    ["ownership", openHand, "Khaled Omar"],
  ])("the %s window closes when someone else removes the person, and the page says they left", async (_, openIt, name) => {
    await openIt();
    const list = server.rows["memberships:list"];
    await change({ "memberships:list": [rami] });
    await isClosed();
    // The title says why, and the keyboard is put there, so a screen reader reads it too.
    const title = screen.getByRole("heading", { level: 1 });
    expect(plain(title.textContent)).toBe(plain(fill(words.CrewLeft, { name })));
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(server.sent).toEqual([]);
    await change({ "memberships:list": list });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("one's own removal of someone takes them off the list first, and is still told as done", async () => {
    const answer = held();
    server.answers["memberships:remove"] = answer.answer;
    await openRemove();
    press(words.CrewRemoveOk, dialog());
    await change({ "memberships:list": [rami] });
    expect(screen.queryByRole("dialog")).not.toBeNull();
    await answer.give(removal(true, "SUCCEEDED"));
    await isClosed();
    expect(server.said.map(plain)).toEqual([plain(fill(words.CrewRemoved, { name: "Samer Nasser" }))]);
  });

  test.each([
    ["the person left", () => change({ "memberships:list": [rami] }), "Membership not found in this organization.", words.CrewRefGone],
    ["the permission went", () => nowI(khaled, ["view:users"]), SERVER_SAYS_NO, words.CrewRefAllowed],
  ])("a refusal that arrives after the window has nothing to stand on is still told: %s", async (_, meanwhile, said, ours) => {
    const answer = held();
    server.answers["memberships:updateRole"] = () => answer.answer().then(refuses(said));
    as(khaled);
    server.rows["roles:list"] = [roles.manager, roles.sales, roles.falseOwner];
    await openRole();
    choose("Manager");
    press(words.CrewRoleChange, dialog());
    await meanwhile();
    await answer.give();
    await isClosed();
    expect(server.said).toEqual([ours]);
  });

  test("a person whose role is deleted meanwhile cannot be given another one, and the page says that", async () => {
    await openRole();
    await change({ ...teamWith({ roleName: "UNKNOWN" }), "roles:list": Object.values(roles).filter((one) => one !== roles.sales) });
    await isClosed();
    expect(screen.getAllByRole("alert").map((one) => one.textContent)).toContain(words.CrewWhyRoleGone);
  });

  test("ownership handed over ends its own offer, and is still told as done", async () => {
    const answer = held();
    server.answers["memberships:transferOwnership"] = answer.answer;
    await openHand();
    choose("Sales");
    press(words.CrewHandOpen, dialog());
    const wasOwner = person("rami", "Rami Haddad", roles.sales);
    as(wasOwner);
    await change({ "memberships:list": [wasOwner, person("khaled", "Khaled Omar", roles.principal), samer] });
    await answer.give();
    await isClosed();
    expect(server.said.map(plain)).toEqual(["Khaled Omar is an owner now. Your role is Sales."]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

test("roles that could not be read offer no choice and say so", async () => {
  server.rows["roles:list"] = undefined;
  team(rami, khaled, samer, person("nada", "Nada", roles.principal));
  await openRole();
  expect(pageText()).toContain(words.CrewRolesReading);
  expect(choices()).toEqual([]);
  press(words.CrewRoleChange, dialog());
  expect(server.sent).toEqual([]);
});
