"use client";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { ExpensesPage } from "@/components/expenses/page/ExpensesPage";
import { PERMISSIONS } from "@/lib/permissions";

export default function ExpensesAddress() {
  return (
    <RoleGuard permissions={[PERMISSIONS.VIEW_EXPENSES]}>
      <ExpensesPage />
    </RoleGuard>
  );
}
