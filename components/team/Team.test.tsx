/** SCRUM-1207: the Team page. What it may count, and to whom it offers what. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import TeamPage from "@/app/(dashboard)/[orgId]/team/page";
import {
  as, button, change, khaled, pageText, person, plain, rami, role, roles, samer, seats, server, startAgain, team, words,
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

const names = () => [...document.querySelectorAll("li a")].map((row) => plain(row.querySelector("bdi")?.textContent));
const row = (name: string) => screen.getByRole("link", { name: new RegExp(name) });
const nothingCounted = () => {
  expect(pageText()).not.toContain("only one");
  expect(pageText()).not.toMatch(/\d+ (person|people)/);
};

describe("a number is said only about a list that was read whole", () => {
  test("a failed list says so and offers another try, and never that you are alone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.rows["memberships:list"] = new Error("raw server words");
    render(<TeamPage />);
    expect(screen.getByRole("alert").textContent).toContain(words.CrewFailed);
    expect(pageText()).not.toContain("raw server words");
    nothingCounted();
    team(rami, khaled);
    fireEvent.click(screen.getByRole("button", { name: words.WorkRetry }));
    expect(names()).toEqual(["Rami Haddad", "Khaled Omar"]);
  });

  test("while it loads nothing is said about the team", () => {
    delete server.rows["memberships:list"];
    render(<TeamPage />);
    expect(screen.getByRole("status").textContent).toContain(words.Loading);
    nothingCounted();
  });

  test("one person on an unfinished list is not alone, and the rest is asked for", async () => {
    server.whole = false;
    team(rami);
    render(<TeamPage />);
    expect(names()).toEqual(["Rami Haddad"]);
    expect(pageText()).toContain(words.CrewReading);
    expect(server.moreAsked).toBeGreaterThan(0);
    nothingCounted();
    server.whole = true;
    await change({ "memberships:list": [rami, khaled] });
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Your team is 2 people.");
    expect(pageText()).not.toContain(words.CrewReading);
  });

  test("alone, the way to add the first person is the page's one main button", () => {
    team(rami);
    render(<TeamPage />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("You are the only one here");
    fireEvent.click(screen.getByRole("button", { name: words.CrewAddFirst }));
    expect(screen.getByRole("dialog", { name: words.CrewNewTitle })).toBeTruthy();
  });
});

describe("who is offered what", () => {
  test("someone who may only look sees no action and starts no read that would be refused", () => {
    as(samer, ["view:users"]);
    render(<TeamPage />);
    expect(names()).toHaveLength(3);
    expect(button(words.CrewAdd)).toBeNull();
    expect(screen.queryByRole("link", { name: words.CrewRoles })).toBeNull();
    expect(pageText()).toContain(words.CrewViewOnly);
    expect([...server.asked].sort()).toEqual(["memberships:getMyMembership", "memberships:list", "nothing"]);
  });

  test("an owner is known by the server's mark, not by a role called OWNER", () => {
    render(<TeamPage />);
    expect(screen.getByRole("link", { name: words.CrewRoles }).getAttribute("href")).toBe("/org-a/team?tab=roles");
    cleanup();
    as(person("nada", "Nada", roles.falseOwner), ["view:users", "manage:users"]);
    render(<TeamPage />);
    expect(button(words.CrewAdd)).toBeTruthy();
    expect(screen.queryByRole("link", { name: words.CrewRoles })).toBeNull();
  });

  test("the roles stay at the same address for an owner, and only for an owner", () => {
    server.search = "tab=roles";
    render(<TeamPage />);
    expect(screen.getAllByRole("button", { name: words.EditPermissions })).toHaveLength(Object.keys(roles).length);
    expect(button(words.SyncRolePermissions)).toBeTruthy();
    cleanup();
    as(khaled);
    render(<TeamPage />);
    expect(button(words.EditPermissions)).toBeNull();
    expect(names()).toHaveLength(3);
  });
});

describe("the seats", () => {
  test("a full team says so, and an owner gets the way to a bigger plan", () => {
    seats(3, 3);
    render(<TeamPage />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("The team is full: your plan takes 3 people.");
    expect(screen.getByRole("link", { name: words.CrewBigger }).getAttribute("href")).toBe("/org-a/settings/billing");
    cleanup();
    as(khaled);
    render(<TeamPage />);
    expect(pageText()).toContain(words.CrewFullAsk);
    expect(screen.queryByRole("link", { name: words.CrewBigger })).toBeNull();
  });

  test("seats that could not be read are left out, and the team stands", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.rows["subscriptions:getUsageStats"] = new Error("raw server words");
    render(<TeamPage />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Your team is 3 people.");
    expect(pageText()).not.toMatch(/room|full|raw server/);
  });

  test("a plan without a limit says nothing about room", () => {
    seats(3, -1);
    render(<TeamPage />);
    expect(pageText()).not.toMatch(/room|full/);
  });
});

describe("the list", () => {
  test("a deleted role comes first, under its own words, and is never the word the server sends", () => {
    const lost = person("huda", "Huda", role("r-gone", "UNKNOWN", []));
    team(rami, khaled, lost);
    render(<TeamPage />);
    expect(names()[0]).toBe("Huda");
    expect(row("Huda").textContent).toContain(words.CrewRoleDeleted);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("1 person has a role that was deleted.");
    expect(pageText()).not.toContain("UNKNOWN");
  });

  test("a made-up address is not shown as an email", () => {
    team({ ...rami, userEmail: "no-email-user_1@autoflow.local" }, khaled);
    render(<TeamPage />);
    expect(row("Rami").textContent).toContain(words.CrewNoEmail);
    expect(pageText()).not.toContain("autoflow.local");
  });

  test("search and roles narrow it, and nobody found says so with a way back", () => {
    render(<TeamPage />);
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: " KHALED@" } });
    expect(names()).toEqual(["Khaled Omar"]);
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(within(screen.getByRole("group", { name: words.CrewByRole })).getByRole("button", { name: "Sales 1" }));
    expect(names()).toEqual(["Samer Nasser"]);
    fireEvent.change(search, { target: { value: "rami" } });
    expect(names()).toEqual([]);
    expect(pageText()).toContain(words.CrewNoMatch);
    fireEvent.click(screen.getByRole("button", { name: words.CrewShowAll }));
    expect(names()).toHaveLength(3);
  });

  test("the last use orders both ways and is never called being online", () => {
    const now = Date.now();
    team({ ...rami, lastSeenAt: now - 3 * 3_600_000 }, khaled, { ...samer, lastSeenAt: now - 60_000 });
    render(<TeamPage />);
    expect(row("Rami").textContent).toContain("Last used 3 hours ago");
    expect(row("Samer").textContent).toContain(words.CrewUsedNow);
    expect(row("Khaled").textContent).toContain(words.CrewNeverUsed);
    expect(pageText()).not.toMatch(/online|active now/i);
    const order = (value: string) => fireEvent.change(screen.getByRole("combobox"), { target: { value } });
    order("used");
    expect(names()).toEqual(["Samer Nasser", "Rami Haddad", "Khaled Omar"]);
    order("idle");
    expect(names()).toEqual(["Khaled Omar", "Rami Haddad", "Samer Nasser"]);
    order("nameBack");
    expect(names()).toEqual(["Samer Nasser", "Rami Haddad", "Khaled Omar"]);
  });
});
