"use client";
import { use } from "react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { CustomerPage } from "@/components/customers/page/CustomerPage";

export default function CustomerRoute({ params }: Readonly<{ params: Promise<{ customerId: string }> }>) {
  const { customerId } = use(params);
  return (
    <RoleGuard permissions={["view:customers"]}>
      <CustomerPage linkValue={customerId} />
    </RoleGuard>
  );
}
