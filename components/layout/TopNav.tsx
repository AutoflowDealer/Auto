"use client";

import { Bell, Menu, Search, MessagesSquare, MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { openFeedbackPanel } from "@/components/feedback/feedbackWidgetStore";
import { ExpenseAssistantButton } from "@/components/assistant/ExpenseAssistantButton";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { UserButton } from "@clerk/nextjs";
import { usePathname } from "next/navigation";
import { OrgSwitcher } from "@/components/layout/OrgSwitcher";
import { NotificationsBell } from "@/components/layout/NotificationsBell";
import { WhatsNewButton } from "@/components/layout/WhatsNewButton";
import {
  MESSENGER_TRIGGER_ID,
  useMessenger,
} from "@/components/messages/MessengerContext";
import { barBadge, barButton, drawerRow } from "@/components/layout/shellStyles";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { SEARCH_KEYS, useKeyHint } from "@/components/search/searchKeys";
import { findsAnything, searchAccess, searchLabel } from "@/components/search/searchView";
import { SearchWindow } from "@/components/search/SearchWindow";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useWaitingCount } from "@/components/approvals/useApprovalReads";
import { useOrg } from "@/components/providers/OrgProvider";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { SIDE_BAR_SHOWS, useMediaQuery } from "@/hooks/useMediaQuery";
import {
  mainNavigation,
  navLabelKey,
  settingsEntry,
  settingsNavigation,
  tabTitleNavItem,
} from "@/lib/navigation";
import {
  NavigationBrand,
  NavSections,
  PlanCard,
} from "@/components/layout/NavSections";

// Flat list (main + settings) used only to resolve the current page title —
// the drawer renders the grouped sections through the same NavSections as the desktop Sidebar.
const navigation = [...mainNavigation, ...settingsNavigation, settingsEntry];

/** Stands in for a bell whose read failed: no number, so it never reads as "nothing new". */
function NotificationsFallbackLink({ orgId }: { orgId: string | null }) {
  const { t } = useLanguage();
  return (
    <Link
      href={orgId ? `/${orgId}/notifications` : "/"}
      className={barButton}
      aria-label={t("Notifications")}
    >
      <Bell className="size-[21px]" aria-hidden="true" />
    </Link>
  );
}

export function TopNav() {
  const { t, locale } = useLanguage();
  const { activeOrgId } = useOrg();
  const pathname = usePathname();
  const drawerTitle = useRef<HTMLHeadingElement>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // The side bar takes over from the drawer when the window grows.
  const sideBarShows = useMediaQuery(SIDE_BAR_SHOWS) === true;
  if (sideBarShows && isMobileMenuOpen) setIsMobileMenuOpen(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBoxRef = useRef<HTMLButtonElement>(null);
  const searchIconRef = useRef<HTMLButtonElement>(null);
  const searchKeyHint = useKeyHint();
  // Panels opened from the drawer return focus here: the drawer row is gone by then.
  const menuTriggerRef = useRef<HTMLButtonElement>(null);

  const currentNavItem = navigation.find((item) =>
    pathname.startsWith(`/${activeOrgId}${item.href}`),
  );
  const pageHasHeading =
    currentNavItem?.name === "Dashboard" ||
    pathname === `/${activeOrgId}/payroll`;
  const pageTitle = currentNavItem ? t(navLabelKey(currentNavItem)) : "AutoFlow";
  // SCRUM-631: the tab says which section this is, in the user's language. Off-nav
  // routes and the deal pages keep their own metadata title.
  const titleNavItem = tabTitleNavItem(pathname, activeOrgId);
  // Same list and match order as `currentNavItem`, so `pageTitle` is its menu label.
  useDocumentTitle(titleNavItem ? `${pageTitle} | AutoFlow` : null);

  const myMembership = useQuery(
    api.memberships.getMyMembership,
    activeOrgId ? { orgId: activeOrgId } : "skip",
  );
  const permissions = myMembership?.permissions || [];
  const isOwner = myMembership?.isSystemOwnerRole === true;
  // Null while the permissions load: the search is there, and names no kind yet.
  const findable = myMembership === undefined ? null : searchAccess(isOwner, permissions);
  const canSearch = findable === null || findsAnything(findable);
  // Getting the permission back must not open the window by itself.
  if (!canSearch && searchOpen) setSearchOpen(false);
  const searchName = searchLabel({ t, locale }, findable);
  const logoUrl = useQuery(
    api.orgSettings.getLogoUrl,
    activeOrgId ? { orgId: activeOrgId } : "skip",
  );

  const waitingCount = useWaitingCount(activeOrgId, permissions);

  const { toggleList, isListOpen } = useMessenger();
  const unreadMessages = useQuery(
    api.directMessages.getUnreadCount,
    activeOrgId ? { orgId: activeOrgId } : "skip",
  );

  return (
    <header className="warm-shell sticky top-0 z-30 w-full shrink-0 border-b bg-(--shell-page)">
      {activeOrgId && canSearch && (
        <SearchWindow
          orgId={activeOrgId}
          access={findable}
          open={searchOpen}
          onOpenChange={setSearchOpen}
          buttons={[searchBoxRef, searchIconRef]}
        />
      )}
      {/* Main nav bar */}
      <div className="flex min-h-14 w-full items-center gap-1 px-2 md:min-h-[63px] md:gap-1.5 md:px-4 lg:px-9">
        {/* Start: phone menu, or the page title and search */}
        <div className="flex items-center md:min-w-0 md:flex-1">
          <Sheet open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
            <SheetTrigger asChild>
              <button ref={menuTriggerRef} type="button" className={`${barButton} shell-bar:hidden`}>
                <Menu className="size-[21px]" aria-hidden="true" />
                <span className="sr-only">{t("ToggleNavigationMenu")}</span>
              </button>
            </SheetTrigger>
            {/* Sheet uses logical start positioning. Mirror only its physical slide animation. */}
            <SheetContent
              side="left"
              onOpenAutoFocus={(event) => {
                if (drawerTitle.current) {
                  event.preventDefault();
                  drawerTitle.current.focus();
                }
              }}
              onCloseAutoFocus={(event) => {
                if (!sideBarShows) return;
                // The menu button is hidden now; the bar is where the drawer's links went.
                event.preventDefault();
                (
                  document.querySelector<HTMLElement>("aside :is(a, input, summary)") ??
                  document.getElementById(MESSENGER_TRIGGER_ID)
                )?.focus();
              }}
              onEscapeKeyDown={(event) => {
                const field = event.target;
                if (
                  field instanceof HTMLInputElement &&
                  field.hasAttribute("data-page-finder") &&
                  field.value
                )
                  event.preventDefault();
              }}
              closeLabel={t("Close")}
              aria-describedby={undefined}
              className="warm-shell flex w-[min(88vw,340px)] flex-col gap-0 border-0 bg-(--shell-panel) p-0 rtl:data-[state=open]:slide-in-from-right rtl:data-[state=closed]:slide-out-to-right motion-reduce:animate-none [&>button]:end-3 [&>button]:top-2.5 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center [&>button]:rounded-xl [&>button]:opacity-100 [&>button]:hover:bg-accent [&>button]:data-[state=open]:bg-transparent [&>button]:focus:ring-offset-0"
            >
              <SheetHeader className="h-16 shrink-0 justify-center space-y-0 border-b px-5 py-0 text-start">
                <SheetTitle
                  ref={drawerTitle}
                  tabIndex={-1}
                  className="flex items-center outline-none"
                >
                  <NavigationBrand logoUrl={logoUrl} />
                </SheetTitle>
              </SheetHeader>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none]">
                <div className="px-3 py-4">
                  <NavSections
                    permissions={permissions}
                    isOwner={isOwner}
                    density="drawer"
                    badges={{ Approvals: waitingCount }}
                    onNavigate={() => setIsMobileMenuOpen(false)}
                  />
                </div>
                <div className="flex flex-col border-t px-3 py-2 pb-[max(.5rem,env(safe-area-inset-bottom))]">
                  <PlanCard
                    permissions={permissions}
                    isOwner={isOwner}
                    density="drawer"
                    onNavigate={() => setIsMobileMenuOpen(false)}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      openFeedbackPanel();
                    }}
                    className={drawerRow}
                  >
                    <MessageSquarePlus
                      className="size-[18px] shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span className="flex-1">{t("ShellFeedback")}</span>
                  </button>
                  <OptionalWidgetBoundary widget="expense-assistant-drawer">
                    <ExpenseAssistantButton
                      variant="drawer"
                      permissions={permissions}
                      onOpen={() => setIsMobileMenuOpen(false)}
                      returnFocusTo={() => menuTriggerRef.current}
                    />
                  </OptionalWidgetBoundary>
                </div>
              </div>
            </SheetContent>
          </Sheet>

          <div className="hidden min-w-0 flex-1 items-center gap-4 md:flex">
            {!pageHasHeading && (
              <h1 className="hidden truncate lg:block lg:max-w-[45%] text-lg font-extrabold [body:has(main_h1)_&]:hidden">
                {pageTitle}
              </h1>
            )}
            {/* Beside the side bar on a tablet there is room for the icon only. */}
            {canSearch && (
              <button
                ref={searchBoxRef}
                type="button"
                aria-haspopup="dialog"
                aria-keyshortcuts={SEARCH_KEYS}
                onClick={() => setSearchOpen(true)}
                className="hidden min-h-11 min-w-0 max-w-md flex-1 items-center gap-3 rounded-xl bg-(--shell-panel) px-4 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex"
              >
                <span className="min-w-0 flex-1 truncate text-start">{searchName}</span>
                {searchKeyHint && (
                  <kbd dir="ltr" aria-hidden="true" className="hidden shrink-0 font-sans text-xs font-medium xl:inline">
                    {searchKeyHint}
                  </kbd>
                )}
              </button>
            )}
          </div>
        </div>

        <OrgSwitcher />

        {/* End: search below lg, language, updates, feedback, assistant, messages, bell, account */}
        <div className="ms-auto flex shrink-0 items-center md:ms-0">
          {canSearch && (
            <button
              ref={searchIconRef}
              type="button"
              className={`${barButton} lg:hidden`}
              aria-label={searchName}
              aria-haspopup="dialog"
              aria-keyshortcuts={SEARCH_KEYS}
              onClick={() => setSearchOpen(true)}
            >
              <Search className="size-[21px]" aria-hidden="true" />
            </button>
          )}
          <LanguageSwitcher />
          <OptionalWidgetBoundary widget="whats-new">
            <WhatsNewButton />
          </OptionalWidgetBoundary>
          {/* Feedback: here from md up; on phones it lives in the menu drawer */}
          <button
            type="button"
            onClick={openFeedbackPanel}
            className={cn(barButton, "hidden md:inline-grid")}
            aria-label={t("ShellFeedback")}
            title={t("ShellFeedback")}
          >
            <MessageSquarePlus className="size-[21px]" aria-hidden="true" />
          </button>
          {/* Expense assistant (SCRUM-1039): same placement as Feedback; renders only when allowed and switched on */}
          <OptionalWidgetBoundary widget="expense-assistant-bar">
            <ExpenseAssistantButton variant="bar" permissions={permissions} />
          </OptionalWidgetBoundary>
          {/* Messenger button: the only entry to the conversation list (no floating button, SCRUM-612) */}
          <button
            type="button"
            onClick={toggleList}
            className={barButton}
            aria-label={t("Messages")}
            aria-expanded={isListOpen}
            id={MESSENGER_TRIGGER_ID}
          >
            <MessagesSquare className="size-[21px]" aria-hidden="true" />
            {unreadMessages != null && unreadMessages > 0 && (
              <span className={barBadge}>
                {unreadMessages > 9 ? "9+" : unreadMessages}
              </span>
            )}
          </button>
          <OptionalWidgetBoundary
            widget="notifications-bell"
            fallback={<NotificationsFallbackLink orgId={activeOrgId} />}
          >
            <NotificationsBell />
          </OptionalWidgetBoundary>
          <div className="grid h-11 w-9 place-items-center min-[350px]:w-10 min-[390px]:w-11">
            <UserButton />
          </div>
        </div>
      </div>
      {/* On phones and tablets the bar's one line is for the dealership and the buttons, so
          the title gets its own line, only when the page lacks one.
          Messages already names the directory or the open thread. */}
      {!pageHasHeading && pathname !== `/${activeOrgId}/messages` && (
        <h1 className="px-4 pb-2 text-sm font-extrabold [overflow-wrap:anywhere] lg:hidden [body:has(main_h1)_&]:hidden">
          {pageTitle}
        </h1>
      )}
    </header>
  );
}
