"use client";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { CustomerDesk } from "@/components/customers/CustomerDesk";

export default function CustomersPage() {
  return (
    <RoleGuard permissions={["view:customers"]}>
      <CustomerDesk />
    </RoleGuard>
  );
}
