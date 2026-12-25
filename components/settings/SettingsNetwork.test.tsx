/**
 * SCRUM-1207: the "AutoFlow dealer network" settings page. Real page, dialogs and words; only the
 * server is replaced. `updateProfile` stores the whole profile, so what the page sends is the point.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import NetworkPage from "@/app/(dashboard)/[orgId]/settings/marketplace/page";
import { dictionaries } from "@/lib/i18n/dictionaries";

const server = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  sent: [] as [string, Record<string, unknown>][],
  answer: async (): Promise<unknown> => null,
  locale: "en" as "en" | "ar",
  version: 0,
  listeners: new Set<() => void>(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    server.listeners.add(listener);
    return () => server.listeners.delete(listener);
  };
  return {
    useQuery: (ref: never, args: unknown) => {
      useSyncExternalStore(subscribe, () => server.version);
      if (args === "skip") return undefined;
      const row = server.rows[getFunctionName(ref)];
      if (row instanceof Error) throw row;
      return row;
    },
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/marketplace" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: server.locale,
    isRtl: server.locale === "ar",
    t: (key: string) => (dictionaries[server.locale] as Record<string, string>)[key] ?? key,
  }),
}));

const PROFILE = "marketplaceDealers:getMyProfile";
const DAY = 86_400_000;
const NOW = new Date(2026, 11, 24, 10).getTime();
const profile = {
  _id: "p1", orgId: "org-a", isOptedIn: true, areas: ["Amman", "Zarqa"], brandsCarried: ["Kia"], whatsappNumber: "0790000100",
  tier: "FREE_FOUNDING", leadsUsedThisPeriod: 0, createdAt: NOW - 22 * DAY, foundingWindowEndsAt: NOW + 38 * DAY,
};

/** The server's newest answer, on an open page. */
function push(value: unknown) {
  act(() => {
    server.rows[PROFILE] = value;
    server.version++;
    server.listeners.forEach((listener) => listener());
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  server.sent = [];
  server.locale = "en";
  server.answer = async () => null;
  server.rows = { [PROFILE]: profile, "orgSettings:get": { dealershipName: "Example Motors" } };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const AREAS = "Which areas do you serve?";
const MAKES = "Which makes do you mostly have?";
type Place = Pick<typeof screen, "getByRole">;
const box = (name: RegExp | string, where: Place = screen) => where.getByRole<HTMLTextAreaElement>("textbox", { name });
const type = (name: RegExp | string, value: string, where?: Place) => fireEvent.change(box(name, where), { target: { value } });
const press = (name: string, where: Place = screen) => fireEvent.click(where.getByRole("button", { name }));
const dialog = () => within(screen.getByRole("dialog"));
/** The next call stays on its way until it is done or refused; the ones after it are answered at once. */
function held() {
  const end = { done: () => {}, refuse: () => {} };
  const next = server.answer;
  server.answer = () => {
    server.answer = next;
    return new Promise((resolve, reject) => {
      end.done = () => resolve(null);
      end.refuse = () => reject(new Error("lost"));
    });
  };
  return { done: () => end.done(), refuse: () => end.refuse() };
}
const stored = { orgId: "org-a", areas: ["Amman", "Zarqa"], brandsCarried: ["Kia"], whatsappNumber: "0790000100" };

describe("saving", () => {
  test("before the profile arrives nothing can be written or saved", () => {
    server.rows[PROFILE] = undefined;
    render(<NetworkPage />);
    expect(screen.getByRole("status").textContent).toBe("Loading the network settings");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("saving sends the newest stored profile with only the owner's change in it", async () => {
    render(<NetworkPage />);
    type(MAKES, "Kia\nHyundai");
    push({ ...profile, whatsappNumber: "0791111111" });
    press("Save");
    await waitFor(() =>
      expect(server.sent).toEqual([
        ["marketplaceDealers:updateProfile", { ...stored, isOptedIn: true, brandsCarried: ["Kia", "Hyundai"], whatsappNumber: "0791111111" }],
      ]),
    );
  });

  test("a dealer who left somewhere else meanwhile is not joined again by a save", () => {
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    push({ ...profile, isOptedIn: false });
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.getByRole("button", { name: "Join again" })).toBeTruthy();
    expect(server.sent).toEqual([]);
  });

  test("a field changed somewhere else while it is edited is refused until the owner chooses", async () => {
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    push({ ...profile, areas: ["Aqaba"] });
    expect(box(AREAS).value).toBe("Irbid");
    press("Save");
    expect(server.sent).toEqual([]);
    expect(screen.getByRole("alert").textContent).toMatch(/It is now: Aqaba/);
    press("Keep mine");
    press("Save");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0][1].areas).toEqual(["Irbid"]);
  });

  test("a stored list that only looks the same is still a different value", () => {
    server.rows[PROFILE] = { ...profile, areas: ["Amman\nZarqa"] };
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    push({ ...profile, areas: ["Amman", "Zarqa"] });
    press("Save");
    expect(server.sent).toEqual([]);
  });

  test("the new one can be taken, and then there is nothing to save", () => {
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    push({ ...profile, areas: ["Aqaba"] });
    press("Take the new one");
    expect(box(AREAS).value).toBe("Aqaba");
    expect(screen.queryByRole("alert")).toBeNull();
    press("Save");
    expect(server.sent).toEqual([]);
  });

  test("lines and both kinds of comma separate, and doubles count once", async () => {
    render(<NetworkPage />);
    type(AREAS, "عمّان، الزرقاء\nIrbid, Amman ,\n\nIrbid");
    press("Save");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0][1].areas).toEqual(["عمّان", "الزرقاء", "Irbid", "Amman"]);
  });

  test.each([
    [AREAS, "areas", 20],
    [MAKES, "brandsCarried", 40],
  ])("%s: one over the limit is refused, the limit itself is not", async (name, field, most) => {
    render(<NetworkPage />);
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `N${i}`).join("\n");
    type(name, lines(most + 1));
    press("Save");
    expect(server.sent).toEqual([]);
    expect(box(name).getAttribute("aria-invalid")).toBe("true");
    type(name, lines(most));
    press("Save");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    expect(server.sent[0][1][field]).toHaveLength(most);
  });

  test("what was typed after the press is still there once the save is done", async () => {
    let done = () => {};
    server.answer = () => new Promise((resolve) => { done = () => resolve(null); });
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    press("Save");
    fireEvent.click(screen.getByRole("button", { name: "Saving…" }));
    type(AREAS, "Irbid\nAqaba");
    push({ ...profile, areas: ["Irbid"] });
    await act(async () => done());
    expect(server.sent).toHaveLength(1);
    expect(box(AREAS).value).toBe("Irbid\nAqaba");
    expect(screen.queryByRole("alert")).toBeNull();
    server.answer = async () => null;
    press("Save");
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1][1].areas).toEqual(["Irbid", "Aqaba"]);
  });

  test("typing the stored value again while another one is on its way is a change of its own", async () => {
    const answer = held();
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    press("Save");
    type(AREAS, "Amman\nZarqa");
    expect(screen.getByText("Your changes are not saved yet.")).toBeTruthy();
    push({ ...profile, areas: ["Irbid"] });
    await act(async () => answer.done());
    expect(box(AREAS).value).toBe("Amman\nZarqa");
    expect(screen.getByText("Your changes are not saved yet.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    press("Save");
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1][1].areas).toEqual(["Amman", "Zarqa"]);
  });

  test("once that save is refused, the stored value is no change again, also when it moves on", async () => {
    const answer = held();
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    press("Save");
    type(AREAS, "Amman\nZarqa");
    await act(async () => answer.refuse());
    expect(screen.getByRole("alert").textContent).toMatch(/not saved/);
    expect(box(AREAS).value).toBe("Amman\nZarqa");
    expect(screen.getByText("Nothing changed yet.")).toBeTruthy();
    press("Save");
    expect(server.sent).toHaveLength(1);
    push({ ...profile, areas: ["Aqaba"] });
    expect(box(AREAS).value).toBe("Aqaba");
    expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull();
  });

  const back = () => type(AREAS, "Amman\nZarqa");
  const theirs = () => push({ ...profile, areas: ["Aqaba"] });
  test.each([
    ["before it is typed back", [theirs, back], () => {}],
    ["after it is typed back", [back, theirs], () => {}],
    ["together with the refusal", [back], theirs],
  ])("the old value typed back stays when that save is refused and another one arrived %s", async (_name, meanwhile, last) => {
    const answer = held();
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    press("Save");
    meanwhile.forEach((step) => step());
    await act(async () => {
      last();
      answer.refuse();
    });
    expect(box(AREAS).value).toBe("Amman\nZarqa");
    expect(screen.getAllByRole("alert")[0].textContent).toMatch(/It is now: Aqaba/);
    press("Keep mine");
    press("Save");
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1][1].areas).toEqual(["Amman", "Zarqa"]);
  });

  // `updateProfile` patches the number also when it is left out, and that clears it.
  test("a first number emptied while it is being saved is still a change, and the next save leaves it out", async () => {
    server.rows[PROFILE] = { ...profile, whatsappNumber: undefined };
    const answer = held();
    render(<NetworkPage />);
    type(/WhatsApp/, "0791111111");
    press("Save");
    type(/WhatsApp/, "");
    push({ ...profile, whatsappNumber: "0791111111" });
    await act(async () => answer.done());
    expect(screen.getByText("Your changes are not saved yet.")).toBeTruthy();
    press("Save");
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1][1].whatsappNumber).toBeUndefined();
  });
});

describe("joining", () => {
  test("opening the page joins nobody; the button in the dialog sends one join", async () => {
    server.rows[PROFILE] = null;
    let done = () => {};
    server.answer = () => new Promise((resolve) => { done = () => resolve(null); });
    render(<NetworkPage />);
    press("Join the network");
    expect(server.sent).toEqual([]);
    type(AREAS, "Amman", dialog());
    const join = dialog().getByRole("button", { name: "Join, 60 days free" });
    fireEvent.click(join);
    fireEvent.click(join);
    fireEvent.submit(join.closest("form")!);
    expect(server.sent).toEqual([
      ["marketplaceDealers:updateProfile", { orgId: "org-a", isOptedIn: true, areas: ["Amman"], brandsCarried: [], whatsappNumber: undefined }],
    ]);
    await act(async () => done());
  });

  test.each([
    ["days left", NOW + 5 * DAY, /5 of your 60 free days are left/],
    ["days over", NOW - DAY, /free days are over/],
  ])("joining again, %s: no new 60 days are promised, and what was kept is sent back", async (_name, foundingWindowEndsAt, words) => {
    server.rows[PROFILE] = { ...profile, isOptedIn: false, foundingWindowEndsAt };
    render(<NetworkPage />);
    press("Join again");
    expect(document.body.textContent).toMatch(words);
    expect(document.body.textContent).not.toMatch(/60 days free|first 60 days/);
    press("Join again", dialog());
    await waitFor(() => expect(server.sent).toEqual([["marketplaceDealers:updateProfile", { ...stored, isOptedIn: true }]]));
  });

  test("a refused join says so in the dialog and keeps what was typed", async () => {
    server.rows[PROFILE] = null;
    server.answer = async () => { throw new Error("lost"); };
    render(<NetworkPage />);
    press("Join the network");
    type(AREAS, "Amman", dialog());
    press("Join, 60 days free", dialog());
    expect((await dialog().findByRole("alert")).textContent).toMatch(/not saved/);
    expect(box(AREAS, dialog()).value).toBe("Amman");
  });
});

test("leaving asks first, then sends back the areas, makes and number that are stored", async () => {
  render(<NetworkPage />);
  type(AREAS, "Irbid");
  fireEvent.click(screen.getByText("Leave the network"));
  fireEvent.click(await screen.findByRole("button", { name: "Leave the network" }));
  expect(server.sent).toEqual([]);
  press("Leave", dialog());
  await waitFor(() => expect(server.sent).toEqual([["marketplaceDealers:updateProfile", { ...stored, isOptedIn: false }]]));
});

describe("a save and leaving never cross: each sends the whole profile", () => {
  const openLeave = async () => {
    fireEvent.click(screen.getByText("Leave the network"));
    fireEvent.click(await screen.findByRole("button", { name: "Leave the network" }));
  };

  test("leaving while a save runs says why it waits, then sends what that save stored", async () => {
    const answer = held();
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    press("Save");
    await openLeave();
    press("Leave", dialog());
    expect((await dialog().findByRole("alert")).textContent).toMatch(/still being saved.*press Leave again/);
    expect(server.sent).toHaveLength(1);
    push({ ...profile, areas: ["Irbid"] });
    await act(async () => answer.done());
    press("Leave", dialog());
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1][1]).toEqual({ ...stored, areas: ["Irbid"], isOptedIn: false });
  });

  test("a save while leaving runs sends nothing, and says so", async () => {
    render(<NetworkPage />);
    type(AREAS, "Irbid");
    const form = box(AREAS).closest("form")!;
    await openLeave();
    const answer = held();
    press("Leave", dialog());
    await act(async () => { fireEvent.submit(form); });
    expect(server.sent.map(([, args]) => args.isOptedIn)).toEqual([false]);
    expect(form.textContent).toMatch(/You are leaving the network, so this was not saved/);
    await act(async () => answer.refuse());
    fireEvent.click(dialog().getByRole("button", { name: "Close" }));
    expect(box(AREAS).value).toBe("Irbid");
  });
});

describe("what the dealer has", () => {
  const show = (change: object) => {
    server.rows[PROFILE] = { ...profile, ...change };
    render(<NetworkPage />);
  };
  test("free days over: listed, but no requests, and no price is named", () => {
    show({ foundingWindowEndsAt: NOW });
    const now = screen.getByRole("region", { name: "Your 60 free days are over." });
    expect(within(now).getByText(/still listed/)).toBeTruthy();
    expect(within(now).getByRole("link", { name: "See the plans" }).getAttribute("href")).toBe("/org-a/settings/billing");
    expect(document.body.textContent).not.toMatch(/JOD/);
  });
  test("an old profile without a stored end counts 60 days from its first day", () => {
    show({ foundingWindowEndsAt: undefined });
    expect(screen.getByText(/38 of your 60 free days are left/)).toBeTruthy();
  });
  test("a package counts the replies sent, and starts again after 30 days", () => {
    const pack = { tier: "LEAD_PACKAGE", leadQuota: 10, leadsUsedThisPeriod: 10 };
    show({ ...pack, leadPeriodStartedAt: NOW - 29 * DAY });
    expect(screen.getByRole("region", { name: "You used all 10 replies in your package." })).toBeTruthy();
    expect(screen.getByText(/until 25 Dec 2026/)).toBeTruthy();
    cleanup();
    show({ ...pack, leadPeriodStartedAt: NOW - 30 * DAY });
    expect(screen.getByText(/You sent 0 of the 10 replies/)).toBeTruthy();
  });
  test("a featured dealer has no limit", () => {
    show({ tier: "FEATURED", foundingWindowEndsAt: NOW - DAY });
    expect(screen.getByText(/featured dealer/)).toBeTruthy();
  });
  test("a read that failed says so, and another try works", () => {
    server.rows[PROFILE] = new Error("Server Error");
    render(<NetworkPage />);
    expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/);
    server.rows[PROFILE] = profile;
    press("Try again");
    expect(box(AREAS).value).toBe("Amman\nZarqa");
  });
});
