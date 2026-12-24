import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccountingPart } from "@/components/accounting/AccountingPart";
import { isAccountingPart } from "@/components/accounting/accountingParts";
import { RoleGuard } from "@/components/auth/RoleGuard";

export const metadata: Metadata = {
  title: "Accounting | AutoFlow",
};

/** One accounting page at its own address. The names are in components/accounting/accountingParts.ts. */
export default async function AccountingPartPage({
  params,
}: Readonly<{ params: Promise<{ orgId: string; part: string }> }>) {
  const { part } = await params;
  if (!isAccountingPart(part)) notFound();
  return (
    <RoleGuard permissions={["view:finance"]}>
      <AccountingPart part={part} />
    </RoleGuard>
  );
}
