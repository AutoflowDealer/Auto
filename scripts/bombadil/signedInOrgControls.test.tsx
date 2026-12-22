// SCRUM-1177: the organisation switcher is on every signed-in page. This renders
// the real OrgSwitcher with the real wording and runs it through the explorer's
// click filter: nothing in it may be reachable, or a run can create, rename or
// switch organisation and leave the attested seat.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrgSwitcher } from "@/components/layout/OrgSwitcher";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { allowsSignedInClick, readRestrictedUiOpen } from "./signedInSafety";

const state = vi.hoisted(() => ({ lang: "en" }));
vi.mock("@/components/providers/OrgProvider", () => ({
  useOrg: () => ({ activeOrgId: "org1", setActiveOrgId: () => undefined }),
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => {
      const words: Record<string, string> = state.lang === "ar" ? dictionaries.ar : dictionaries.en;
      return words[key] ?? key;
    },
  }),
}));
vi.mock("convex/react", () => ({
  useQuery: () => [{ _id: "org1", name: "QA Motors" }],
  useMutation: () => async () => "org2",
}));

const ORIGIN = "http://localhost:3000";
const allowed = (element: Element) =>
  allowsSignedInClick(
    {
      href: element.getAttribute("href"),
      textContent: element.textContent,
      accessibleName: element.getAttribute("aria-label"),
    },
    ORIGIN,
  );

afterEach(cleanup);

describe.each(["en", "ar"] as const)("the organisation switcher (%s)", (lang) => {
  it.each(["AddOrganization", "RenameCurrent"] as const)(
    "offers no way into %s",
    async (key) => {
      state.lang = lang;
      render(<OrgSwitcher />);
      expect(readRestrictedUiOpen(document)).toBe(false);
      fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });
      const item = await screen.findByRole("menuitem", { name: dictionaries[lang][key] });
      expect(allowed(item)).toBe(false);
      // The open menu (which also lists other organisations) stops every action.
      expect(readRestrictedUiOpen(document)).toBe(true);
      fireEvent.click(item);
      await screen.findByRole("dialog");
      // So does the dialog: its submit is only "Create" or "Save Changes".
      expect(readRestrictedUiOpen(document)).toBe(true);
    },
  );
});

describe("ordinary menus and dialogs", () => {
  it("stay explorable", () => {
    render(
      <>
        <div role="menu">
          <button type="button">Edit</button>
        </div>
        <div role="dialog">
          Create vehicle
          <button type="button">Create</button>
          <button type="button">Save Changes</button>
        </div>
      </>,
    );
    expect(readRestrictedUiOpen(document)).toBe(false);
    for (const button of screen.getAllByRole("button")) {
      expect(allowed(button), button.textContent ?? "").toBe(true);
    }
  });
});
