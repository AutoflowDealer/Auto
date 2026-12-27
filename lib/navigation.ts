import {
  Car,
  Users,
  LayoutDashboard,
  Target,
  BadgeDollarSign,
  Shield,
  Receipt,
  ListChecks,
  FileText,
  UserCog,
  Plug,
  Network,
  LineChart,
  Settings,
  Store,
  BookOpen,
  TrendingUp,
  Sliders,
  GitBranch,
  FormInput,
  Percent,
  Wallet,
  Building2,
  MessageSquarePlus,
  MessageCircle,
  Megaphone,
  Bell,
  Globe2,
  CreditCard,
  Truck,
  Handshake,
  type LucideIcon,
} from "lucide-react";

/**
 * The sidebar sections (SCRUM-890). A new nav item joins a section by naming
 * its id in the item's own `group` field, which is the only line it needs.
 */
export type NavGroupId = "overview" | "customersSales" | "inventorySourcing" | "financeReports" | "settings";

/**
 * Where an item is rendered. `sidebar` (the default) is the grouped list in the
 * desktop sidebar and the mobile drawer. `header` items live in the top bar
 * (Notifications: the bell), `footer` items in the plan card (Billing) and
 * `settings` items on the Settings page only. All stay in the catalog so
 * permissions, the page finder, tab titles and audits still see them.
 */
export type NavPlacement = "sidebar" | "header" | "footer" | "settings";

/** The groups of the Settings page, in display order, with their heading's translation key. */
export const SETTINGS_SECTIONS = [
  { id: "dealership", titleKey: "SettingsDealership" },
  { id: "selling", titleKey: "SettingsSelling" },
  { id: "customers", titleKey: "SettingsCustomers" },
  { id: "outside", titleKey: "SettingsOutside" },
  { id: "account", titleKey: "SettingsAccount" },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

export interface NavItem {
  name: string;
  /** Translation key of the wording shown in menus when it differs from `name`, which stays the item's identity. */
  label?: string;
  href: string;
  icon: LucideIcon;
  /** The sidebar section this item belongs to. */
  group: NavGroupId;
  /** Where the item is rendered; omit for the sidebar. */
  placement?: NavPlacement;
  /** Makes the item a door on the Settings page: its group there and the key of the line saying what is inside. */
  door?: { section: SettingsSectionId; hintKey: string };
  /** Permission string required to see this item. Omit for always-visible items. */
  permission?: string;
  /**
   * Visible to a member holding ANY of these. Used where two different roles
   * do different work on the same screen: Approvals is the profit-approval
   * queue for `approve:requests` AND the deposit-request queue for whoever may
   * confirm receipt (`confirm:finance_disbursement`, i.e. accountants), and
   * gating it on `manage:users` alone left accountants with no way in
   * (SCRUM-444). When present it replaces `permission`.
   */
  anyPermission?: readonly string[];
  /** What the page's own guard asks for on top of `permission`, so a menu never shows a page that refuses. */
  pagePermission?: string;
  /** When true, only the OWNER role may see this item — overrides `permission`. */
  ownerOnly?: boolean;
}

export interface NavGroup {
  id: NavGroupId;
  /** Translation key of the section caption; omit for a block of direct rows. */
  captionKey?: string;
}

/** Sidebar sections in display order. */
export const NAV_GROUPS: readonly NavGroup[] = [
  { id: "overview" },
  { id: "customersSales", captionKey: "NavGroupCustomersSales" },
  { id: "inventorySourcing", captionKey: "NavGroupInventorySourcing" },
  { id: "financeReports", captionKey: "NavGroupFinanceReports" },
  // Team and Settings: direct rows, so no caption.
  { id: "settings" },
];

/**
 * Primary navigation. Array order is display order within a group, so keep each
 * group's items together. Notifications is reached from the header bell.
 */
export const mainNavigation: NavItem[] = [
  { name: "Dashboard", label: "NavHome", href: "/dashboard", icon: LayoutDashboard, group: "overview", permission: "manage:users" },
  { name: "Tasks", href: "/tasks", icon: ListChecks, group: "overview", permission: "view:tasks" },
  {
    name: "Approvals",
    href: "/approvals",
    icon: Shield,
    group: "overview",
    anyPermission: ["approve:requests", "confirm:finance_disbursement"],
  },
  { name: "Notifications", href: "/notifications", icon: Bell, group: "overview", placement: "header" },
  { name: "Leads", label: "NavLeads", href: "/leads", icon: Target, group: "customersSales", permission: "view:leads" },
  { name: "AdsPage", href: "/ads", icon: Megaphone, group: "customersSales", permission: "view:ads_performance" },
  { name: "SocialInbox", label: "NavSocialInbox", href: "/social-inbox", icon: MessageCircle, group: "customersSales", permission: "view:leads" },
  { name: "Customers", href: "/customers", icon: Users, group: "customersSales", permission: "view:customers" },
  // The Deals list is the one entry into every deal, cash or financed; the
  // legacy `/applications` list stays reachable by URL (SCRUM-215).
  { name: "DealsTitle", href: "/deals", icon: FileText, group: "customersSales", permission: "view:sales" },
  { name: "Sales", label: "NavSales", href: "/sales", icon: BadgeDollarSign, group: "customersSales", permission: "view:sales" },
  { name: "Vehicles", label: "NavVehicles", href: "/vehicles", icon: Car, group: "inventorySourcing", permission: "view:vehicles" },
  { name: "Sourcing", label: "NavSourcing", href: "/sourcing", icon: Truck, group: "inventorySourcing", permission: "view:finance" },
  { name: "Suppliers", label: "NavSuppliers", href: "/suppliers", icon: Building2, group: "inventorySourcing", permission: "view:finance" },
  {
    name: "MarketplaceRequests",
    href: "/marketplace/requests",
    icon: Handshake,
    group: "inventorySourcing",
    permission: "marketplace:respond",
  },
  { name: "Accounting", href: "/accounting", icon: BookOpen, group: "financeReports", permission: "view:finance" },
  { name: "Expenses", label: "NavExpenses", href: "/expenses", icon: Receipt, group: "financeReports", permission: "view:expenses" },
  { name: "Commissions", href: "/commissions", icon: TrendingUp, group: "financeReports", permission: "view:commissions" },
  { name: "Payroll", href: "/payroll", icon: Wallet, group: "financeReports", permission: "view:payroll" },
  { name: "Reports", href: "/reports", icon: LineChart, group: "financeReports", permission: "view:reports" },
];

// Every /settings/* route is gated to the OWNER role at the layout level
// (app/(dashboard)/[orgId]/settings/layout.tsx uses RoleGuard ownerOnly),
// since settings administration can't be delegated. "Team" is the
// exception — it lives outside /settings and gates itself internally
// (Members tab stays open to anyone with manage:users; only its own
// Roles & Permissions tab is OWNER-only). The /settings/* items are the doors of
// the Settings page, in display order; Billing is also the sidebar's plan card.
export const settingsNavigation: NavItem[] = [
  { name: "Team", label: "NavTeam", href: "/team", icon: UserCog, group: "settings", permission: "manage:users", pagePermission: "view:users" },
  {
    name: "GeneralSettings", label: "DoorGeneral", href: "/settings/general", icon: Settings, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "dealership", hintKey: "DoorGeneralHint" },
  },
  {
    name: "Branches", href: "/settings/branches", icon: Store, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "dealership", hintKey: "DoorBranchesHint" },
  },
  {
    name: "FinanceSettings", label: "DoorFinance", href: "/settings/finance", icon: Building2, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "selling", hintKey: "DoorFinanceHint" },
  },
  // "Commission rules" (not "Commission"): the earned Commissions screen is in Finance.
  {
    name: "CommissionRules", label: "DoorCommission", href: "/settings/commission", icon: Percent, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "selling", hintKey: "DoorCommissionHint" },
  },
  {
    name: "Pipeline", label: "DoorPipeline", href: "/settings/pipeline", icon: GitBranch, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "customers", hintKey: "DoorPipelineHint" },
  },
  {
    name: "LeadSources", label: "DoorLeadSources", href: "/settings/lead-sources", icon: Sliders, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "customers", hintKey: "DoorLeadSourcesHint" },
  },
  {
    name: "CustomFields", label: "DoorCustomFields", href: "/settings/custom-fields", icon: FormInput, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "customers", hintKey: "DoorCustomFieldsHint" },
  },
  {
    name: "Integrations", label: "DoorIntegrations", href: "/settings/integrations", icon: Plug, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "outside", hintKey: "DoorIntegrationsHint" },
  },
  {
    name: "Website", label: "DoorWebsite", href: "/settings/website", icon: Globe2, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "outside", hintKey: "DoorWebsiteHint" },
  },
  {
    name: "MarketplaceSettingsTitle", label: "DoorMarketplace", href: "/settings/marketplace", icon: Network, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "outside", hintKey: "DoorMarketplaceHint" },
  },
  {
    name: "Billing", label: "DoorBilling", href: "/settings/billing", icon: CreditCard, group: "settings", placement: "footer", ownerOnly: true,
    door: { section: "account", hintKey: "DoorBillingHint" },
  },
  {
    name: "FeedbackInbox", label: "DoorFeedback", href: "/settings/feedback", icon: MessageSquarePlus, group: "settings", placement: "settings", ownerOnly: true,
    door: { section: "account", hintKey: "DoorFeedbackHint" },
  },
];

/** The one sidebar row for every /settings/* page. It has no rule of its own: see `visibleNavGroups`. */
export const settingsEntry: NavItem = { name: "Settings", href: "/settings", icon: Settings, group: "settings" };

/** The translation key a menu shows for `item`. */
export function navLabelKey(item: NavItem): string {
  return item.label ?? item.name;
}

/** Whether a member holding `permissions` may see `item` (ownerOnly is handled by callers). */
export function navItemPermitted(item: NavItem, permissions: readonly string[]): boolean {
  if (item.pagePermission && !permissions.includes(item.pagePermission)) return false;
  if (item.anyPermission) return item.anyPermission.some((p) => permissions.includes(p));
  if (!item.permission) return true;
  return permissions.includes(item.permission);
}

/**
 * The one visibility rule for every nav surface: an owner-only item is for the
 * qualified OWNER role alone and ignores `permission`; every other item follows
 * `navItemPermitted`.
 */
export function isNavItemVisible(item: NavItem, permissions: readonly string[], isOwner: boolean): boolean {
  if (item.ownerOnly) return isOwner;
  return navItemPermitted(item, permissions);
}

export interface VisibleNavGroup {
  group: NavGroup;
  items: NavItem[];
}

/** Where `item` is rendered (the sidebar unless it says otherwise). */
export function navPlacementOf(item: NavItem): NavPlacement {
  return item.placement ?? "sidebar";
}

/** The Settings page's doors this member may open, each by the item's own rule. */
export function visibleSettingsDoors(permissions: readonly string[], isOwner: boolean): NavItem[] {
  return settingsNavigation.filter((item) => item.door && isNavItemVisible(item, permissions, isOwner));
}

/**
 * The sidebar sections this member sees, in display order, with sections that
 * have nothing visible dropped. The Settings row is there exactly when at least
 * one door behind it is. Header, footer and settings-page items are not part of
 * it; see `visibleFooterNavItems` and `visibleSettingsDoors`.
 */
export function visibleNavGroups(permissions: readonly string[], isOwner: boolean): VisibleNavGroup[] {
  const catalog = [...mainNavigation, ...settingsNavigation];
  if (visibleSettingsDoors(permissions, isOwner).length > 0) catalog.push(settingsEntry);
  return NAV_GROUPS.map((group) => ({
    group,
    items: catalog.filter(
      (item) =>
        item.group === group.id &&
        navPlacementOf(item) === "sidebar" &&
        isNavItemVisible(item, permissions, isOwner)
    ),
  })).filter((section) => section.items.length > 0);
}

/** Footer items (the owner's plan card) this member sees. */
export function visibleFooterNavItems(permissions: readonly string[], isOwner: boolean): NavItem[] {
  return [...mainNavigation, ...settingsNavigation].filter(
    (item) => navPlacementOf(item) === "footer" && isNavItemVisible(item, permissions, isOwner)
  );
}

/**
 * Whether `pathname` is on `href` or beneath it. Matching on a path-segment
 * boundary keeps `/org/sales-reports` from lighting up `/org/sales`.
 */
export function isNavPathActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Whether a stored link of this organization opens for a member, by the rule of the page it leads to.
 * A page that is not in the navigation has no rule here, and its own guard answers.
 */
export function mayOpen(link: string, orgId: string, permissions: readonly string[], isOwner: boolean): boolean {
  const [pathname] = link.split(/[?#]/);
  const page = [...mainNavigation, ...settingsNavigation].find((item) => isNavPathActive(pathname, `/${orgId}${item.href}`));
  return !page || isNavItemVisible(page, permissions, isOwner);
}

/**
 * Routes nested under a nav section that are a different kind of page and
 * export their own title: a sale's deal page lives under /sales but is a deal.
 */
const OWN_TITLE_ROUTES: readonly RegExp[] = [/\/sales\/[^/]+\/deal\/?$/];

/**
 * The nav section whose localized name titles the browser tab for `pathname`
 * (SCRUM-631), or null when the route's own metadata title should stand —
 * off-nav routes, the routes above, and before the org is known.
 */
export function tabTitleNavItem(pathname: string, orgId: string | null | undefined): NavItem | null {
  if (!orgId) return null;
  if (OWN_TITLE_ROUTES.some((route) => route.test(pathname))) return null;
  return (
    [...mainNavigation, ...settingsNavigation, settingsEntry].find((item) =>
      pathname.startsWith(`/${orgId}${item.href}`)
    ) ?? null
  );
}
