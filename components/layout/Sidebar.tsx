"use client";

import { visibleNavGroups } from "@/lib/navigation";
import Link from "next/link";
import { useOrg } from "@/components/providers/OrgProvider";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  NavigationBrand,
  NavSections,
  PlanCard,
} from "@/components/layout/NavSections";

export function Sidebar() {
  const { activeOrgId } = useOrg();

  const myMembership = useQuery(
    api.memberships.getMyMembership,
    activeOrgId ? { orgId: activeOrgId } : "skip",
  );
  const permissions = myMembership?.permissions || [];
  const isOwner = myMembership?.isSystemOwnerRole === true;
  const home = visibleNavGroups(permissions, isOwner)
    .flatMap((group) => group.items)
    .find((item) => item.name === "Dashboard");
  const logoUrl = useQuery(
    api.orgSettings.getLogoUrl,
    activeOrgId ? { orgId: activeOrgId } : "skip",
  );

  const canSeeApprovals = permissions.includes("approve:requests");
  const pendingCount = useQuery(
    api.approvals.countPending,
    activeOrgId && canSeeApprovals ? { orgId: activeOrgId } : "skip",
  );

  return (
    <aside className="hidden md:flex flex-col self-stretch w-64 shrink-0 warm-shell border-e bg-(--shell-panel)">
      <div className="sticky top-0 flex h-dvh min-h-0 flex-col">
        {/* 64px, the same height as the top bar, so the two borders line up. */}
        <div className="flex h-16 items-center px-5 border-b shrink-0">
          {home && activeOrgId ? (
            <Link
              href={`/${activeOrgId}${home.href}`}
              className="flex items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <NavigationBrand logoUrl={logoUrl} />
            </Link>
          ) : (
            <NavigationBrand logoUrl={logoUrl} />
          )}
        </div>

        {/* The rows shrink to fit (see DENSITY in NavSections), so this only
            moves on a window under about 640px high, and then without a bar. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 [scrollbar-width:none]">
          <NavSections
            permissions={permissions}
            isOwner={isOwner}
            density="desktop"
            badges={{ Approvals: pendingCount }}
          />
        </div>

        <div className="shrink-0 border-t px-3 py-1.5 empty:hidden">
          <PlanCard
            permissions={permissions}
            isOwner={isOwner}
            density="desktop"
          />
        </div>
      </div>
    </aside>
  );
}
