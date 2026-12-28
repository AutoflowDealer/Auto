/** SCRUM-1207 and SCRUM-674: one person's page. Nobody is offered what the server refuses them. */
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import MemberRoute from "@/app/(dashboard)/[orgId]/team/[membershipId]/page";
import {
  as, button, change, khaled, openRow, pageText, person, plain, press, rami, refuses, role, roles, samer, server, SERVER_SAYS_NO, startAgain,
  team, words,
} from "./__fixtures__/teamKit";

vi.mock("convex/react", async () => (await import("./__fixtures__/teamKit")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/teamKit")).navigation);
vi.mock("@/components/providers/OrgProvider", async () => (await import("./__fixtures__/teamKit")).org);
vi.mock("@/components/providers/LanguageProvider", async () => (await import("./__fixtures__/teamKit")).language);
vi.mock("@/components/ui/sonner", async () => (await import("./__fixtures__/teamKit")).sonner);

beforeEach(startAgain);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const open = async (membershipId: string) => {
  const params = Promise.resolve({ membershipId });
  await act(async () => {
    render(
      <Suspense fallback={null}>
        <MemberRoute params={params} />
      </Suspense>,
    );
  });
};
const nada = person("nada", "Nada Saleh", roles.principal);

/** What the page of `who` offers: each action's button, or none. */
const offered = async (who: { _id: string }) => {
  await open(who._id);
  openRow(words.CrewRole);
  openRow(words.CrewRate);
  openRow(words.CrewHand);
  const all = {
    message: button(words.CrewMessage),
    role: button(words.CrewRoleChange),
    rate: button(words.CrewRateChange),
    leads: screen.queryByRole("switch"),
    remove: button(words.CrewRemove),
    handOver: button(words.CrewHandOpen),
  };
  return Object.entries(all).filter(([, control]) => control !== null).map(([name]) => name);
};

describe("who is offered what, by the server's own rules", () => {
  test.each([
    ["an owner, on someone else", rami, khaled, ["message", "role", "rate", "leads", "remove", "handOver"], null],
    ["an owner, on another owner", rami, nada, ["message", "role", "rate", "leads", "remove"], null],
    ["an owner, on themselves",rami, rami, ["rate", "leads"], words.CrewWhyOwnOwner],
    ["a manager, on a seller", khaled, samer, ["message", "role", "rate", "leads", "remove"], null],
    ["a manager, on an owner", khaled, rami, ["message", "rate", "leads"], words.CrewWhyOwner],
    ["a manager, on themselves",khaled, khaled, ["rate", "leads", "remove"], words.CrewWhyOwnRole],
  ] as const)("%s", async (_, me, who, actions, why) => {
    team(rami, khaled, samer, nada);
    as(me);
    expect(await offered(who)).toEqual(actions);
    if (why) expect(pageText()).toContain(why);
  });

  test("someone who may only look: a message, no change, no rate of others, and no read that would be refused", async () => {
    as(samer, ["view:users"]);
    expect(await offered(khaled)).toEqual(["message"]);
    expect(pageText()).not.toContain(words.CrewRate);
    expect([...server.asked].sort()).toEqual(["memberships:getMyMembership", "memberships:list", "nothing", "roles:list"]);
    cleanup();
    expect(await offered(samer)).toEqual([]);
    expect(pageText()).toContain("5%");
    expect([...server.asked]).not.toContain("orgSettings:getCommissionMode");
  });

  test("a role called OWNER that the server does not mark is not an owner", async () => {
    const false_ = person("adel", "Adel", roles.falseOwner);
    team(rami, khaled, false_);
    as(khaled);
    expect(await offered(false_)).toEqual(["message", "role", "rate", "leads", "remove"]);
    expect(pageText()).not.toContain(words.CrewIsOwner);
  });

  test("someone whose role was deleted can be removed and not given another role", async () => {
    const lost = person("huda", "Huda", role("r-gone", "UNKNOWN", []));
    team(rami, lost);
    expect(await offered(lost)).toEqual(["message", "rate", "leads", "remove"]);
    expect(pageText()).toContain(words.CrewWhyRoleGone);
    expect(pageText()).toContain("The role Huda had was deleted.");
    expect(pageText()).not.toContain("UNKNOWN");
  });

  test("a role that is really called UNKNOWN is not a deleted one", async () => {
    const odd = role("r-odd", "UNKNOWN", ["view:leads"]);
    const huda = person("huda", "Huda", odd);
    server.rows["roles:list"] = [...Object.values(roles), odd];
    team(rami, huda);
    expect(await offered(huda)).toEqual(["message", "role", "rate", "leads", "remove", "handOver"]);
    expect(pageText()).toContain("UNKNOWN");
    expect(pageText()).not.toContain("was deleted");
  });

  test.each([
    ["not read yet", undefined],
    ["not readable", new Error("raw server words")],
  ])("while the roles are %s, no role is called deleted", async (_, answer) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.rows["roles:list"] = answer;
    team(rami, person("huda", "Huda", role("r-gone", "UNKNOWN", [])));
    await open("m-huda");
    expect(pageText()).toContain(words.CrewRoleUnread);
    expect(pageText()).not.toMatch(/was deleted|UNKNOWN|raw server/);
  });
});

describe("who is here", () => {
  test("an unknown id says one thing, once the whole team was read", async () => {
    server.whole = false;
    await open("m-someone");
    expect(pageText()).not.toContain(words.CrewUnknown);
    server.whole = true;
    await change({});
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(words.CrewUnknown);
    expect(pageText()).not.toMatch(/dealership/i);
  });

  test("a failed read is not an unknown person", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.rows["memberships:list"] = new Error("raw server words");
    await open("m-samer");
    expect(screen.getByRole("alert").textContent).toContain(words.CrewOneFailed);
    expect(pageText()).not.toMatch(/raw server words|not on your team/);
  });

  test("someone who leaves while the page is open is said to have left", async () => {
    await open("m-samer");
    await change({ "memberships:list": [rami, khaled] });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/Samer Nasser.* is no longer on the team/);
    expect(button(words.CrewRemove)).toBeNull();
  });
});

describe("what the page says about them", () => {
  test("a rate of 0 is said as none, for the server does not tell the two apart", async () => {
    await open("m-khaled");
    expect(pageText()).toContain(words.CrewRateNone);
  });

  test("the last use is said without its own title again", async () => {
    team(rami, khaled, { ...samer, lastSeenAt: Date.now() - 3 * 3_600_000 });
    await open("m-samer");
    const row = [...document.querySelectorAll("summary")].find((one) => one.textContent?.startsWith(words.CrewUse));
    expect(row?.textContent).toBe(`${words.CrewUse}3 hours ago`);
  });

  test("whether the rate is used is said only when the server tells how commissions are worked out", async () => {
    await open("m-samer");
    openRow(words.CrewRate);
    expect(pageText()).toContain(words.CrewRateUse);
    await change({ "orgSettings:getCommissionMode": "MANUAL" });
    expect(pageText()).toContain(words.CrewRateIdle);
    await change({ "orgSettings:getCommissionMode": null });
    expect(pageText()).not.toContain(words.CrewRateIdle);
    expect(pageText()).not.toContain(words.CrewRateUse);
  });

  test("tasks cut off by the server are at least that many", async () => {
    server.rows["tasks:dueSummary"] = {
      late: { count: 2, capped: false }, days: [{ count: 3, capped: false, start: 0 }], later: { count: 500, capped: true },
      laterStart: 0, timeZone: "Asia/Amman",
    };
    await open("m-samer");
    expect(pageText()).toContain("At least 505 open tasks");
    expect(pageText()).toContain("2 are late");
  });

  test("tasks that could not be counted are not none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.rows["tasks:dueSummary"] = new Error("raw server words");
    await open("m-samer");
    expect(pageText()).toContain(words.CrewWorkFailed);
    expect(pageText()).not.toMatch(/No open tasks|raw server/);
  });

  test("what a role allows comes from its permissions, not its name", async () => {
    const plain_ = person("adel", "Adel", roles.falseOwner);
    team(rami, plain_);
    await open("m-adel");
    const allowed = screen.getByRole("heading", { name: words.CrewCannot }).parentElement!;
    expect(allowed.textContent).toContain(words.CrewDo_cost);
    expect(screen.queryByRole("heading", { name: words.CrewCan })).toBeNull();
  });
});

describe("the two changes made on the page itself", () => {
  test("pressing the lead switch twice sends one change, and a refusal is ours and leaves it as stored", async () => {
    server.answers["memberships:setLeadAutoAssignmentExcluded"] = refuses(SERVER_SAYS_NO);
    await open("m-samer");
    const lead = screen.getByRole("switch");
    act(() => {
      lead.click();
      lead.click();
    });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(words.CrewRefAllowed));
    expect(server.sent).toEqual([
      ["memberships:setLeadAutoAssignmentExcluded", { orgId: "org-a", membershipId: "m-samer", excluded: true }],
    ]);
    expect(lead.getAttribute("aria-checked")).toBe("false");
    expect(pageText()).not.toContain("raw server words");
  });

  test("the lead switch is the choice to leave someone out, and turning it off promises them no leads", async () => {
    // A ready manager's role is one the server never gives leads to by itself.
    team(rami, { ...khaled, excludeFromLeadAutoAssignment: true });
    await open("m-khaled");
    const lead = screen.getByRole("switch", { name: "Leave out of automatic leads" });
    expect(lead.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(lead);
    await waitFor(() => expect(server.said.map(plain)).toEqual(["Khaled Omar is no longer left out of automatic leads."]));
    expect(server.sent).toEqual([
      ["memberships:setLeadAutoAssignmentExcluded", { orgId: "org-a", membershipId: "m-khaled", excluded: false }],
    ]);
    expect(pageText()).toContain("their role still decides");
  });

  test("a message opens the chat with this person, once", async () => {
    server.answers["directMessages:getOrCreateDm"] = async () => "chat-1";
    await open("m-samer");
    const message = button(words.CrewMessage)!;
    act(() => {
      message.click();
      message.click();
    });
    await waitFor(() => expect(server.went).toEqual(["/org-a/messages?chat=chat-1"]));
    expect(server.sent).toEqual([["directMessages:getOrCreateDm", { orgId: "org-a", otherUserId: "u-samer" }]]);
  });

  test("a chat that did not open says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.answers["directMessages:getOrCreateDm"] = async () => Promise.reject(new Error("raw server words"));
    await open("m-samer");
    press(words.CrewMessage);
    expect((await screen.findByRole("alert")).textContent).toBe(words.CrewMessageFailed);
  });

  test("the page has no field for a rate until its window is opened", async () => {
    await open("m-samer");
    openRow(words.CrewRate);
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(button(words.CrewRateChange)!);
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
  });
});
