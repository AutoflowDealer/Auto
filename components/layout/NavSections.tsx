"use client";

import { useEffect, useId, useRef, useState } from "react";
import { PageFinder } from "./PageFinder";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import {
  ChevronDown,
  CreditCard,
  UsersRound,
  CarFront,
  ChartNoAxesCombined,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import Image from "next/image";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { cn } from "@/lib/utils";
import {
  isNavPathActive,
  navLabelKey,
  visibleFooterNavItems,
  visibleNavGroups,
  visibleSettingsDoors,
  type NavItem,
  type VisibleNavGroup,
} from "@/lib/navigation";

export function NavigationBrand({ logoUrl }: { logoUrl?: string | null }) {
  const { t } = useLanguage();
  if (logoUrl)
    return (
      <Image
        unoptimized
        src={logoUrl}
        alt={t("Dealership")}
        width={160}
        height={40}
        className="h-10 w-auto max-w-[160px] rounded-lg bg-white object-contain px-2"
      />
    );
  return (
    <span
      dir="ltr"
      className="inline-flex items-center gap-2 font-inter text-[22px] font-bold tracking-tight text-foreground"
    >
      <Image
        src="/icon.png"
        alt=""
        width={48}
        height={48}
        className="size-12 rounded-xl"
        priority
      />
      <span>
        Auto<span className="text-primary">Flow</span>
      </span>
    </span>
  );
}

export type NavDensity = "desktop" | "drawer";

/**
 * Row height and the gap around the dividing lines. The desktop list has no
 * scroll bar of its own, so its rows give way on a short window instead: 13 rows
 * (the owner's list with the longest group open) share what the brand, finder,
 * plan row and gaps (15.5rem) leave, between 30 and 44 px each.
 */
const DENSITY: Record<NavDensity, string> = {
  desktop:
    "[--nav-row:clamp(1.875rem,calc((100dvh-15.5rem)/13),2.75rem)] [--nav-gap:clamp(0.25rem,1.1dvh,0.75rem)]",
  drawer: "[--nav-row:2.75rem] [--nav-gap:0.75rem]",
};

const ROW =
  "relative flex min-h-(--nav-row) w-full items-center gap-3 rounded-[10px] px-3 py-0.5 text-start text-[15px] leading-tight font-semibold text-foreground transition-colors hover:bg-accent motion-reduce:transition-none";
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const ICON = "size-[18px] shrink-0 text-muted-foreground";
const DIVIDED = "mt-(--nav-gap) border-t pt-(--nav-gap)";

interface NavRowProps {
  item: NavItem;
  orgId: string;
  pathname: string;
  /** Inside an open group the group's own icon is enough. */
  nested?: boolean;
  badge?: number | null;
  onNavigate?: () => void;
}

function NavRow({
  item,
  orgId,
  pathname,
  nested,
  badge,
  onNavigate,
}: NavRowProps) {
  const { t } = useLanguage();
  const active = isNavPathActive(pathname, `/${orgId}${item.href}`);
  return (
    <li>
      <Link
        href={`/${orgId}${item.href}`}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          ROW,
          FOCUS_RING,
          active &&
            "bg-(--shell-page) font-extrabold before:absolute before:start-1 before:h-5 before:w-1 before:rounded-full before:bg-primary hover:bg-(--shell-page)",
        )}
      >
        {!nested && <item.icon className={ICON} aria-hidden="true" />}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {t(navLabelKey(item))}
        </span>
        {badge != null && badge > 0 && (
          <span className="rounded-full bg-(--shell-badge) px-[7px] text-xs font-bold leading-5 text-white">
            {badge}
          </span>
        )}
      </Link>
    </li>
  );
}

const AREA_ICONS: Partial<Record<VisibleNavGroup["group"]["id"], LucideIcon>> = {
  customersSales: UsersRound,
  inventorySourcing: CarFront,
  financeReports: ChartNoAxesCombined,
};

interface NavSectionProps extends Omit<NavRowProps, "item" | "badge" | "nested"> {
  section: VisibleNavGroup;
  density: NavDensity;
  badges?: NavSectionsProps["badges"];
  expanded: boolean;
  onToggle: () => void;
}

function NavSection({
  section,
  badges,
  expanded,
  onToggle,
  density,
  ...row
}: NavSectionProps) {
  const { t } = useLanguage();
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const list = listRef.current;
    (
      list?.querySelector('[aria-current="page"]') ?? list?.firstElementChild
    )?.scrollIntoView?.({ block: "nearest" });
  }, [expanded]);
  const { group, items } = section;
  const Icon = AREA_ICONS[group.id];
  const direct = !Icon || items.length === 1;
  const links = items.map((item) => (
    <NavRow
      key={item.name}
      item={item}
      nested={!direct}
      badge={badges?.[item.name]}
      {...row}
    />
  ));
  if (direct) return <ul>{links}</ul>;

  const active = items.find((item) =>
    isNavPathActive(row.pathname, "/" + row.orgId + item.href),
  );
  const caption = t(group.captionKey ?? "NavMainLabel");
  const list = (
    <ul
      ref={listRef}
      id={listId}
      aria-label={caption}
      hidden={!expanded}
      className="mb-1 ms-5 border-s ps-2"
    >
      {links}
    </ul>
  );

  // Native summary activation, coordinated by one open id.
  return (
    <details
      open={expanded}
      onKeyDown={(event) => {
        if (event.key === "Escape" && expanded && density === "desktop") {
          event.preventDefault();
          event.currentTarget.querySelector<HTMLElement>("summary")?.focus();
          onToggle();
        }
      }}
    >
      <summary
        className={cn(
          ROW,
          "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
          FOCUS_RING,
        )}
        aria-current={active && !expanded ? "location" : undefined}
        aria-controls={listId}
        onClick={(event) => {
          event.preventDefault();
          onToggle();
        }}
      >
        <Icon className={ICON} aria-hidden />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {caption}
          {active && !expanded && (
            <span className="block text-xs font-bold text-primary">
              {t(navLabelKey(active))}
            </span>
          )}
        </span>
        <ChevronDown
          size={14}
          aria-hidden
          className={cn(
            "shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            expanded && "rotate-180",
          )}
        />
      </summary>
      {list}
    </details>
  );
}

interface NavSectionsProps {
  permissions: readonly string[];
  isOwner: boolean;
  density: NavDensity;
  /** Count badges by nav item name (Approvals); the caller owns who may see which count. */
  badges?: Readonly<Record<string, number | null | undefined>>;
  /** Called after a link is chosen, so the drawer can close. */
  onNavigate?: () => void;
}

export function NavSections(props: NavSectionsProps) {
  const { activeOrgId } = useOrg();
  const pathname = usePathname();
  if (!activeOrgId) return null;
  return (
    <Navigation
      key={pathname}
      {...props}
      pathname={pathname}
      orgId={activeOrgId}
    />
  );
}

function Navigation({
  permissions,
  isOwner,
  density,
  badges,
  onNavigate,
  orgId,
  pathname,
}: NavSectionsProps & { orgId: string; pathname: string }) {
  const { t } = useLanguage();

  const sections = visibleNavGroups(permissions, isOwner);
  const areas = sections.filter((section) => section.group.id in AREA_ICONS);
  const blocks = [
    sections.filter((section) => section.group.id === "overview"),
    areas,
    sections.filter((section) => section.group.id === "settings"),
  ].filter((block) => block.length > 0);
  const active = areas.find((section) =>
    section.items.some((item) =>
      isNavPathActive(pathname, "/" + orgId + item.href),
    ),
  );
  // An explicit close (null) lasts until the route changes. Undefined follows
  // the current route, including when membership arrives after first render.
  const [choice, choose] = useState<VisibleNavGroup["group"]["id"] | null>();
  const open = choice === undefined ? active?.group.id : choice;

  // A page behind the Settings row is still found by its own name.
  const searchable = [
    ...new Set([
      ...sections.flatMap((section) => section.items),
      ...visibleSettingsDoors(permissions, isOwner),
      ...visibleFooterNavItems(permissions, isOwner),
    ]),
  ];
  const row = { orgId, pathname, onNavigate };
  return (
    <nav aria-label={t("NavMainLabel")} className={DENSITY[density]}>
      <PageFinder
        items={searchable}
        renderItem={(item, reset) => (
          <NavRow
            key={item.name}
            {...row}
            item={item}
            badge={badges?.[item.name]}
            onNavigate={() => {
              reset();
              onNavigate?.();
            }}
          />
        )}
      >
        {blocks.map((block, index) => (
          <div key={block[0].group.id} className={cn(index > 0 && DIVIDED)}>
            {block.map((section) => (
              <NavSection
                key={section.group.id}
                section={section}
                {...row}
                density={density}
                badges={badges}
                expanded={open === section.group.id}
                onToggle={() =>
                  choose(open === section.group.id ? null : section.group.id)
                }
              />
            ))}
          </div>
        ))}
      </PageFinder>
    </nav>
  );
}

interface PlanCardProps {
  permissions: readonly string[];
  isOwner: boolean;
  density: NavDensity;
  onNavigate?: () => void;
}

/**
 * The owner's plan card: the one entry to Billing (it is no longer a list row).
 * Renders for whoever may see the footer Billing item, the same OWNER gate as before.
 */
export function PlanCard({
  permissions,
  isOwner,
  density,
  onNavigate,
}: PlanCardProps) {
  const { t, isRtl } = useLanguage();
  const { activeOrgId } = useOrg();
  const pathname = usePathname();
  const billing = visibleFooterNavItems(permissions, isOwner)[0];
  const subscription = useQuery(
    api.subscriptions.getMySubscription,
    activeOrgId && billing ? { orgId: activeOrgId } : "skip",
  );
  if (!activeOrgId || !billing) return null;
  const href = `/${activeOrgId}${billing.href}`;
  const active = isNavPathActive(pathname, href);
  return (
    <div data-nav-surface="plan-card">
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-11 items-center gap-3 rounded-[10px] px-3 py-1 hover:bg-accent",
          density === "drawer" ? "text-[15px] font-semibold" : "text-[13px] font-semibold",
          FOCUS_RING,
          active && "bg-(--shell-page) font-extrabold hover:bg-(--shell-page)",
        )}
      >
        <CreditCard size={18} className="shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1">{t(navLabelKey(billing))}</span>
        {subscription?.planDetails && (
          <span className="text-xs text-muted-foreground">
            {isRtl
              ? subscription.planDetails.nameAr
              : subscription.planDetails.name}
          </span>
        )}
      </Link>
    </div>
  );
}
