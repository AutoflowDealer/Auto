"use client";

import { RoleGuard } from "@/components/auth/RoleGuard";
import { BackToSettings } from "@/components/settings/BackToSettings";

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleGuard ownerOnly>
      <BackToSettings />
      {children}
    </RoleGuard>
  );
}
