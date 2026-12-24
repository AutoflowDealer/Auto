import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { accountingHref, partOfOldSection } from "@/components/accounting/accountingParts";
import { AccountingFront } from "@/components/accounting/front/AccountingFront";
import { RoleGuard } from "@/components/auth/RoleGuard";

export const metadata: Metadata = {
  title: "Accounting | AutoFlow",
};

/** The accounting front page. An old `?section=` link goes on to the page that now holds that section. */
export default async function AccountingPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ orgId: string }>;
  searchParams: Promise<{ section?: string | string[] }>;
}>) {
  const [{ orgId }, { section }] = await Promise.all([params, searchParams]);
  const part = partOfOldSection(section);
  if (part) redirect(accountingHref(orgId, part));
  return (
    <RoleGuard permissions={["view:finance"]}>
      <AccountingFront />
    </RoleGuard>
  );
}
