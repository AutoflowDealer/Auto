/** An accounting page inside the real side bar and top bar, and a way to write it out for a picture. Test-only. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, waitFor } from "@testing-library/react";
import { expect } from "vitest";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopNav } from "@/components/layout/TopNav";
import { MessengerProvider } from "@/components/messages/MessengerContext";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";

/** Draws a page. The wrapper markup is that of app/(dashboard)/[orgId]/layout.tsx. */
export async function drawInBars(part: string) {
  const page = await AccountingPartPage({ params: Promise.resolve({ orgId: "org-a", part }) });
  render(
    <LanguageProvider>
      <OrgProvider>
        <MessengerProvider>
          <div className="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40">
            <Sidebar />
            <div className="flex flex-col flex-1 w-full overflow-hidden">
              <TopNav />
              <main className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8">{page}</main>
            </div>
          </div>
        </MessengerProvider>
      </OrgProvider>
    </LanguageProvider>,
  );
  await waitFor(() => expect(document.querySelector("main h1")).toBeTruthy(), { timeout: 20_000 });
}

/** Writes what is drawn to CASH_VISUAL_FIXTURE_DIR, when it is set. */
export function capture(name: string) {
  const dir = process.env.CASH_VISUAL_FIXTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `${name}.html`), document.body.innerHTML);
}

/** What the page and its open window say. */
export const saidByPage = () =>
  document.querySelector("main")!.textContent! + (document.querySelector('[role="dialog"]')?.textContent ?? "");
