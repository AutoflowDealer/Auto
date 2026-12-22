"use client";

import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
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

/** Too low for the longest area to open inside the bar. In rem, like the rows, so larger text counts too. */
const shortWindow = () => window.matchMedia?.("(height < 40rem)");
function onHeightChange(changed: () => void) {
  const query = shortWindow();
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
}

export function Sidebar() {
  const { activeOrgId } = useOrg();
  const short = useSyncExternalStore(
    onHeightChange,
    () => shortWindow()?.matches === true,
    () => false,
  );
  const density = short ? "short" : "desktop";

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
    <aside className="hidden shell-bar:flex flex-col self-stretch w-64 shrink-0 warm-shell border-e bg-(--shell-panel)">
      {/* Above the top bar (z-30), for the links an open area shows beside the bar. */}
      <div className="sticky top-0 z-40 flex h-dvh min-h-0 flex-col">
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

        {/* No scroller: the rows give way to the height (DENSITY in NavSections). */}
        <div className={cn("min-h-0 flex-1 px-3", short ? "py-1.5" : "py-3")}>
          <NavSections
            permissions={permissions}
            isOwner={isOwner}
            density={density}
            badges={{ Approvals: pendingCount }}
          />
        </div>

        <div className={cn("shrink-0 border-t px-3 empty:hidden", short ? "py-0.5" : "py-1.5")}>
          <PlanCard
            permissions={permissions}
            isOwner={isOwner}
            density={density}
          />
        </div>
      </div>
    </aside>
  );
}
