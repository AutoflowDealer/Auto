import { act, fireEvent, render, screen, within } from "@testing-library/react";
import CustomersPage from "@/app/(dashboard)/[orgId]/customers/page";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { forget } from "./customersServer";

/** The real customers page, over the server of `customersServer`. */
export function openCustomers() {
  const page = () => (
    <OrgProvider>
      <LanguageProvider>
        <CustomersPage />
      </LanguageProvider>
    </OrgProvider>
  );
  const view = render(page());
  return {
    /** The server says something else now, and the page hears it. */
    changed: (change: () => void) =>
      act(() => {
        change();
        forget();
        view.rerender(page());
      }),
  };
}

export const button = (name: string) => screen.getByRole("button", { name });
export const press = (name: string) => fireEvent.click(button(name));
/** The row of the customer whose name starts with this. */
export const rowOf = (name: string) =>
  screen.getAllByRole("listitem").find((row) => row.id.startsWith("row-") && row.textContent?.includes(name)) ?? null;
export const rowNames = () =>
  screen.queryAllByRole("listitem").filter((row) => row.id.startsWith("row-")).map((row) => row.id.slice("row-".length));

/** Opens a row's menu, chooses from it and waits for the window that opens once the menu is gone. */
export async function choose(name: string, item: string) {
  const row = rowOf(name);
  if (!row) throw new Error(`No row for ${name}`);
  fireEvent.keyDown(within(row).getByRole("button", { name: /^More for/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
  await screen.findByRole("dialog");
}

export const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Lets answers that were given as promises arrive. */
export const settle = () => act(async () => {});
