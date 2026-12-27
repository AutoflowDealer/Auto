"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { AdminShell } from "@/components/admin/AdminShell";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { outlineButton } from "@/components/page-kit/styles";
import { AccessDenied } from "@/components/ui/access-denied";
import { Toaster } from "@/components/ui/sonner";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const isSuperAdmin = useQuery(api.adminAuth.isSuperAdmin, isAuthenticated ? {} : "skip");

  const isLoading = authLoading || (isAuthenticated && isSuperAdmin === undefined);
  const showLeadReviewDenial = isAuthenticated && isSuperAdmin === false &&
    /^\/admin\/organizations\/[^/]+\/lead-agent\/?$/.test(pathname ?? "");

  useEffect(() => {
    if (isLoading || showLeadReviewDenial) return;
    if (!isAuthenticated || !isSuperAdmin) {
      router.replace("/dashboard");
    }
  }, [isLoading, showLeadReviewDenial, isAuthenticated, isSuperAdmin, router]);

  if (showLeadReviewDenial) {
    return (
      <>
        <header className="flex items-center justify-between gap-4 border-b bg-card px-4 py-3 sm:px-6">
          <span className="font-bold">AutoFlow</span>
          <Link className={outlineButton} href="/dashboard" prefetch={false}>{t("GoToDashboard")}</Link>
        </header>
        <main><AccessDenied variant="page" /></main>
      </>
    );
  }

  if (isLoading || !isAuthenticated || !isSuperAdmin) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-muted/30">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        <p className="text-sm text-muted-foreground">Checking access…</p>
      </div>
    );
  }

  return (
    <>
      <AdminShell>{children}</AdminShell>
      <Toaster />
    </>
  );
}
