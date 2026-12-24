"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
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

export type NavDensity = "desktop" | "short" | "drawer";

/**
 * Row height and the gap around the dividing lines. The desktop bar has no
 * scroller, so its rows give way to the window's height. `desktop` (40rem and
 * up): 13 rows (the owner's list with the longest group open) share what the
 * brand, finder, plan row and gaps (15.5rem) leave. `short` (25rem to 40rem,
 * see Sidebar): an open area shows its links beside the bar, so only the closed
 * list has to fit, 8 rows and the line naming the current page.
 */
const DENSITY: Record<NavDensity, string> = {
  desktop:
    "[--nav-row:clamp(1.875rem,calc((100dvh-15.5rem)/13),2.75rem)] [--nav-gap:clamp(0.25rem,1.1dvh,0.75rem)] [--nav-finder:2.75rem]",
  short:
    "[--nav-row:clamp(1.5rem,calc((100dvh-11rem)/9),2.75rem)] [--nav-gap:clamp(0.25rem,1.1dvh,0.75rem)] [--nav-finder:2rem]",
  drawer: "[--nav-row:2.75rem] [--nav-gap:0.75rem] [--nav-finder:2.75rem]",
};

/** The finder results the bar has room for at its lowest. The drawer shows them all. */
const BAR_RESULTS = 7;

const ROW =
  "relative flex min-h-(--nav-row) w-full items-center gap-3 rounded-[10px] px-3 py-0.5 text-start text-[15px] leading-tight font-semibold text-foreground transition-colors hover:bg-accent motion-reduce:transition-none";
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const ICON = "size-[18px] shrink-0 text-muted-foreground";
const DIVIDED = "mt-(--nav-gap) border-t pt-(--nav-gap)";

/** "page" for the page itself, "true" for a page beneath it. */
function currentMark(pathname: string, href: string): "page" | "true" | undefined {
  if (pathname === href) return "page";
  return isNavPathActive(pathname, href) ? "true" : undefined;
}

interface NavRowProps {
  item: NavItem;
  orgId: string;
  pathname: string;
  /** Inside an open group the group's own icon is enough. */
  nested?: boolean;
  badge?: number | string | null;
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
  const current = currentMark(pathname, `/${orgId}${item.href}`);
  return (
    <li>
      <Link
        href={`/${orgId}${item.href}`}
        onClick={onNavigate}
        aria-current={current}
        className={cn(
          ROW,
          FOCUS_RING,
          current &&
            "bg-(--shell-page) font-extrabold before:absolute before:start-1 before:h-5 before:w-1 before:rounded-full before:bg-primary hover:bg-(--shell-page)",
        )}
      >
        {!nested && <item.icon className={ICON} aria-hidden="true" />}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {t(navLabelKey(item))}
        </span>
        {!!badge && (
          <span dir="ltr" className="rounded-full bg-(--shell-badge) px-[7px] text-xs font-bold leading-5 text-white">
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
  const areaRef = useRef<HTMLDetailsElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const beside = density === "short";
  useLayoutEffect(() => {
    // Whatever closed the area, focus on one of its links goes to its row.
    if (!expanded && listRef.current?.contains(document.activeElement))
      areaRef.current?.querySelector("summary")?.focus();
  }, [expanded]);
  useEffect(() => {
    // Only the drawer moves; the desktop bar always fits.
    if (!expanded || density !== "drawer") return;
    const list = listRef.current;
    (
      list?.querySelector("[aria-current]") ?? list?.firstElementChild
    )?.scrollIntoView?.({ block: "nearest" });
  }, [expanded, density]);
  useEffect(() => {
    if (!expanded || !beside) return;
    const leave = (event: PointerEvent) => {
      if (!areaRef.current?.contains(event.target as Node)) onToggle();
    };
    // Also when a click left the focus on the page and not on the row.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      areaRef.current?.querySelector("summary")?.focus();
      onToggle();
    };
    document.addEventListener("pointerdown", leave);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", leave);
      document.removeEventListener("keydown", escape);
    };
  }, [expanded, beside, onToggle]);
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
      className={
        beside
          ? "absolute start-[calc(100%+1rem)] top-0 min-h-full w-60 rounded-xl border bg-(--shell-panel) p-1.5 shadow-lg [--nav-row:2rem]"
          : "mb-1 ms-5 border-s ps-2"
      }
    >
      {links}
    </ul>
  );

  // Native summary activation, coordinated by one open id.
  return (
    <details
      ref={areaRef}
      open={expanded}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (beside && expanded && next && !event.currentTarget.contains(next))
          onToggle();
      }}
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
          beside && expanded && "bg-accent",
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
          {/* Beside the bar this line stays when the area opens: a press closes the area, and
              a row that changed height would move the rows below before the release. */}
          {active && (beside || !expanded) && (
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
            beside ? "-rotate-90 rtl:rotate-90" : expanded && "rotate-180",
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
  /** Count badges by nav item name (Approvals), as shown ("7", "7+"); the caller owns who may see which count. */
  badges?: Readonly<Record<string, number | string | null | undefined>>;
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
  // Beside the bar the links would cover the page, so there they wait for a click.
  const [choice, choose] = useState<VisibleNavGroup["group"]["id"] | null>();
  const beside = density === "short";
  const open = choice === undefined && !beside ? active?.group.id : choice;

  // A page behind the Settings row is still found by its own name.
  const searchable = [
    ...new Set([
      ...sections.flatMap((section) => section.items),
      ...visibleSettingsDoors(permissions, isOwner),
      ...visibleFooterNavItems(permissions, isOwner),
    ]),
  ];
  const row = {
    orgId,
    pathname,
    onNavigate: () => {
      if (beside) choose(null);
      onNavigate?.();
    },
  };
  return (
    <nav aria-label={t("NavMainLabel")} className={DENSITY[density]}>
      <PageFinder
        items={searchable}
        limit={density === "drawer" ? undefined : BAR_RESULTS}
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
          <div key={block[0].group.id} className={cn("relative", index > 0 && DIVIDED)}>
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
  const current = currentMark(pathname, href);
  return (
    <div data-nav-surface="plan-card">
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={current}
        className={cn(
          "flex items-center gap-3 rounded-[10px] px-3 font-semibold hover:bg-accent",
          density === "short" ? "min-h-8" : "min-h-11 py-1",
          density === "drawer" ? "text-[15px]" : "text-[13px]",
          FOCUS_RING,
          current && "bg-(--shell-page) font-extrabold hover:bg-(--shell-page)",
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
