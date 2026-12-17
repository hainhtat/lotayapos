import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronLeft, ChevronRight, LogOut, Menu, Moon, MoreHorizontal, Sun, UserRound, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/app/auth";
import { useTheme } from "@/app/theme";
import { authorizedGroups, breadcrumbsForPath, destinationMatchesLocation, type NavigationDestination, type NavigationGroup } from "@/lib/navigation";
import { NotificationsDropdown } from "./notifications-dropdown";
import { GlobalSearch } from "./global-search";

function destinationHref(destination: NavigationDestination) {
  return `${destination.path}${destination.search ?? ""}${destination.hash ?? ""}`;
}

function GroupedLinks({ groups, onNavigate, collapsed = false }: { groups: NavigationGroup[]; onNavigate?: () => void; collapsed?: boolean }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  return <div className="space-y-2">
    {groups.map((group) => {
      const containsActive = group.destinations.some((destination) => destinationMatchesLocation(location, destination));
      const expanded = collapsed || containsActive || expandedGroups[group.id] !== false;
      return <section key={group.id} aria-label={t(group.labelKey)}>
      {!collapsed && <button type="button" aria-expanded={expanded} aria-controls={`navigation-group-${group.id}`} onClick={() => setExpandedGroups((current) => ({ ...current, [group.id]: !expanded }))}
        disabled={containsActive} className="mb-0.5 flex min-h-6 w-full items-center justify-between rounded-lg px-2.5 text-left text-[10px] font-semibold uppercase tracking-[.08em] text-[var(--color-text-muted)] outline-none hover:bg-[var(--color-brand-subtle)] hover:text-[var(--color-brand-strong)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-[var(--color-text-muted)]">
        {t(group.labelKey)}<ChevronDown aria-hidden="true" size={13} className={`transition-transform duration-[var(--motion-duration-quick)] ease-[var(--motion-easing-standard)] ${expanded ? "" : "-rotate-90"}`} />
      </button>}
      <div id={`navigation-group-${group.id}`} aria-hidden={!expanded} inert={!expanded} className={`grid transition-[grid-template-rows,opacity] duration-[var(--motion-duration-standard)] ease-[var(--motion-easing-standard)] ${expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className="min-h-0 overflow-hidden space-y-0.5">
        {group.destinations.map(({ id, path, labelKey, icon: Icon, ...destination }) => {
          const item = { id, path, labelKey, icon: Icon, ...destination } as NavigationDestination;
          const current = destinationMatchesLocation(location, item);
          return <Link key={id} to={destinationHref(item)} onClick={onNavigate}
            aria-current={current ? "page" : undefined} title={collapsed ? t(labelKey) : undefined}
            className={`group flex min-h-10 items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-semibold outline-none transition-colors duration-[var(--motion-duration-quick)] ease-[var(--motion-easing-standard)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] ${collapsed ? "justify-center" : ""} ${current ? "bg-[var(--color-brand-subtle)] text-[var(--color-brand-strong)] ring-1 ring-inset ring-[var(--color-brand)]/15" : "text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-raised)] hover:text-[var(--color-text-primary)]"}`}>
            <Icon aria-hidden="true" size={18} strokeWidth={1.8} className={`shrink-0 ${current ? "text-[var(--color-brand-strong)]" : ""}`} />
            <span className={collapsed ? "sr-only" : "min-w-0 flex-1 whitespace-normal leading-[1.15rem]"}>{t(labelKey)}</span>
          </Link>;
        })}
        </div>
      </div>
      </section>;
    })}
  </div>;
}

function AccountActions({ showNotifications = false, inDrawer = false }: { showNotifications?: boolean; inDrawer?: boolean }) {
  const { t, i18n } = useTranslation();
  const { mode, toggle } = useTheme();
  return <div className={inDrawer ? "flex w-full items-center justify-between gap-2" : "flex items-center gap-1 sm:gap-2"}>
    <button type="button" onClick={() => void i18n.changeLanguage(i18n.language === "en" ? "my" : "en")} aria-label={t("language")}
      className="min-h-11 rounded-lg px-2 sm:px-3 text-sm font-semibold text-[var(--color-text-secondary)] outline-none hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]">
      {i18n.language === "en" ? "မြန်မာ" : "English"}
    </button>
    <button type="button" onClick={toggle} aria-label={t("theme")} className="grid size-11 place-items-center rounded-xl text-[var(--color-text-secondary)] outline-none hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]">
      {mode === "dark" ? <Sun aria-hidden="true" size={18} /> : <Moon aria-hidden="true" size={18} />}
    </button>
    {showNotifications && <NotificationsDropdown />}
  </div>;
}

function UserNavigation({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const profile = authorizedGroups(user?.role).find((group) => group.id === "profile")?.destinations[0];
  if (!profile) return null;
  const profileLabel = t(profile.labelKey);
  const roleLabel = user?.role.replaceAll("_", " ") ?? "";
  const profileTitle = [profileLabel, user?.name, roleLabel].filter(Boolean).join(" · ");
  const profileClass = "flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left outline-none transition-colors hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]";
  const logoutClass = "grid size-10 shrink-0 place-items-center rounded-lg text-[var(--color-text-secondary)] outline-none transition-colors hover:bg-[var(--color-surface-raised)] hover:text-[var(--color-text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]";
  if (collapsed) return <section aria-label={t("navProfile")} className="flex flex-col items-center gap-2">
    <NavLink to={destinationHref(profile)} aria-label={profileTitle} title={profileTitle} className="grid size-10 place-items-center rounded-lg text-[var(--color-text-secondary)] outline-none transition-colors hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"><UserRound aria-hidden="true" size={17}/></NavLink>
    <button type="button" onClick={() => void logout()} aria-label={t("logout")} title={t("logout")} className="grid size-10 place-items-center rounded-lg text-[var(--color-text-secondary)] outline-none transition-colors hover:bg-[var(--color-surface-raised)] hover:text-[var(--color-text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"><LogOut aria-hidden="true" size={17}/></button>
  </section>;
  return <section aria-label={t("navProfile")} className="flex min-w-0 items-center gap-1">
    <NavLink to={destinationHref(profile)} aria-label={profileTitle} title={profileTitle} className={({ isActive }) => `${profileClass} ${collapsed ? "min-h-0 size-10 flex-none justify-center px-0" : ""} ${isActive ? "bg-[var(--color-brand-subtle)]" : ""}`}>
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)]"><UserRound aria-hidden="true" size={16}/></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[var(--color-text-primary)]">{user?.name ?? ""}</span><span className="block truncate text-[10px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]">{roleLabel}</span></span>
    </NavLink>
    <button type="button" onClick={() => void logout()} aria-label={t("logout")} title={t("logout")} className={logoutClass}><LogOut aria-hidden="true" size={17}/></button>
  </section>;
}

function useNavigationOverlay(drawerRef: RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
      if (event.key !== "Tab") return;
      const items = drawerRef.current?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])");
      if (!items?.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [drawerRef, onClose]);
}

function Drawer({ groups, onClose, label }: { groups: NavigationGroup[]; onClose: () => void; label: string }) {
  const { t } = useTranslation();
  const drawerRef = useRef<HTMLElement>(null);
  useNavigationOverlay(drawerRef, onClose);
  return <div className="fixed inset-0 z-[70] xl:hidden">
    <button type="button" aria-label={t("closeNavigation")} onClick={onClose} className="absolute inset-0 cursor-default bg-black/40" />
    <aside ref={drawerRef} role="dialog" aria-modal="true" aria-label={label} className="relative flex h-full w-[min(21rem,86vw)] flex-col overflow-y-auto border-r border-[var(--color-border)] bg-[var(--color-surface)] p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl">
      <div className="mb-6 flex items-center justify-between"><img className="h-10 w-auto max-w-[12rem] object-contain" src="/brand/lotaya-lockup-blue.png" alt={t("brand")} /><button type="button" aria-label={t("closeNavigation")} autoFocus onClick={onClose} className="grid size-11 place-items-center rounded-xl focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"><X aria-hidden="true" size={20}/></button></div>
      <nav aria-label={label} className="flex-1"><GroupedLinks groups={groups} onNavigate={onClose} /></nav>
      <div className="border-t border-[var(--color-border)] pt-4"><UserNavigation/><div className="mt-3 border-t border-[var(--color-border)]/70 pt-2"><AccountActions inDrawer /></div></div>
    </aside>
  </div>;
}

function MoreDestinations({ groups, onClose }: { groups: NavigationGroup[]; onClose: () => void }) {
  const { t } = useTranslation();
  const sheetRef = useRef<HTMLElement>(null);
  useNavigationOverlay(sheetRef, onClose);
  return <div className="fixed inset-0 z-[70] flex items-end md:hidden">
    <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/45" />
    <section ref={sheetRef} id="mobile-more-destinations" role="dialog" aria-modal="true" aria-labelledby="mobile-more-title" className="relative flex max-h-[min(82dvh,calc(100dvh-env(safe-area-inset-top)-1rem))] w-full flex-col rounded-t-3xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-2">
        <h2 id="mobile-more-title" className="font-bold">{t("navigationMore")}</h2>
        <button type="button" aria-label={t("closeMoreNavigation")} autoFocus onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-lg focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"><X aria-hidden="true" size={20}/></button>
      </div>
      <nav aria-label={t("navigationMore")} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-3"><GroupedLinks groups={groups} onNavigate={onClose} /></nav>
      <div className="shrink-0 border-t border-[var(--color-border)] px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"><UserNavigation/></div>
    </section>
  </div>;
}

function MobileNavigation({ groups }: { groups: NavigationGroup[] }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const closeMore = useCallback(() => {
    setMoreOpen(false);
    requestAnimationFrame(() => moreTrigger.current?.focus());
  }, []);
  const top = useMemo(() => [
    { id: "home", destinationId: "home", path: "/", labelKey: "navHome", icon: groups.find((group) => group.id === "home")?.destinations[0]?.icon },
    { id: "work", destinationId: "dispatch", path: "/operations/dispatch", labelKey: "navWork", icon: groups.find((group) => group.id === "work")?.destinations.find((destination) => destination.id === "dispatch")?.icon },
    { id: "finance", destinationId: "wallets", path: "/finance", labelKey: "navFinance", icon: groups.find((group) => group.id === "finance")?.destinations.find((destination) => destination.id === "wallets")?.icon },
  ].filter((item) => item.icon && groups.some((group) => group.destinations.some((destination) => destination.id === item.destinationId))), [groups]);
  const secondaryGroups = groups.filter((group) => group.id !== "profile").map((group) => ({ ...group, destinations: group.destinations.filter((destination) => !top.some((item) => item.destinationId === destination.id)) })).filter((group) => group.destinations.length > 0);
  const activeGroup = (id: string) => groups.find((group) => group.id === id)?.destinations.some((destination) => destinationMatchesLocation(location, destination)) ?? false;
  return <>
  {moreOpen && <MoreDestinations groups={secondaryGroups} onClose={closeMore} />}
  <nav aria-label={t("mobileNavigation")} className="fixed inset-x-0 bottom-0 z-50 border-t border-[var(--color-border)] bg-[var(--color-surface)]/96 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur md:hidden">
    <div className="flex min-h-16 items-stretch px-1">
      {top.map((item) => {
        const Icon = item.icon!;
        const active = item.id === "home" ? location.pathname === "/" : item.id === "work" ? activeGroup("work") : activeGroup("finance");
        return <Link key={item.id} to={item.path} aria-current={active ? "page" : undefined} className={`flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold leading-tight outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus)] ${active ? "text-[var(--color-brand-strong)]" : "text-[var(--color-text-secondary)]"}`}>
          <span className={`grid size-7 place-items-center rounded-lg ${active ? "bg-[var(--color-brand-subtle)]" : ""}`}><Icon aria-hidden="true" size={19} strokeWidth={1.9}/></span><span className="max-w-full whitespace-normal text-center">{t(item.labelKey)}</span>
        </Link>;
      })}
      {secondaryGroups.length > 0 && <button type="button" ref={moreTrigger} aria-haspopup="dialog" aria-expanded={moreOpen} aria-controls="mobile-more-destinations" aria-label={moreOpen ? t("closeMoreNavigation") : t("openMoreNavigation")} onClick={() => setMoreOpen(true)} className={`flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold leading-tight outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus)] ${moreOpen ? "text-[var(--color-brand-strong)]" : "text-[var(--color-text-secondary)]"}`}>
        <MoreHorizontal aria-hidden="true" size={20}/><span>{t("navigationMore")}</span>
      </button>}
    </div>
  </nav>
  </>;
}

export function AppShell() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const drawerTriggerRef = useRef<HTMLButtonElement>(null);
  const closeDrawer = useCallback(() => { setDrawerOpen(false); requestAnimationFrame(() => drawerTriggerRef.current?.focus()); }, []);
  const groups = authorizedGroups(user?.role);
  const showAlerts = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE"].includes(user?.role ?? "");
  const breadcrumbs = breadcrumbsForPath(location.pathname, location.search, location.hash);
  return <div className="min-h-dvh bg-[var(--color-canvas)] text-[var(--color-text-primary)]">
    <aside className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-[var(--color-border)]/75 bg-[var(--color-surface)] px-3 py-5 shadow-[8px_0_28px_rgb(46_61_97_/_0.025)] transition-[width] duration-[var(--motion-duration-standard)] ease-[var(--motion-easing-standard)] xl:flex ${collapsed ? "w-[5.25rem]" : "w-64"}`}>
      <div className={`mb-5 flex min-h-12 shrink-0 items-center ${collapsed ? "justify-center" : "justify-between gap-2 px-2"}`}>
        <span className="flex items-center">{collapsed ? <><img src="/brand/lotaya-symbol-blue.png" alt={t("brand")} className="size-10 object-contain dark:hidden"/><img src="/brand/lotaya-symbol-dark.png" alt={t("brand")} className="hidden size-10 object-contain dark:block"/></> : <><img src="/brand/lotaya-lockup-blue.png" alt={t("brand")} className="h-10 max-w-[13rem] object-contain object-left dark:hidden"/><img src="/brand/lotaya-lockup-white.png" alt={t("brand")} className="hidden h-10 max-w-[13rem] object-contain object-left dark:block"/></>}</span>
        {!collapsed && <button type="button" onClick={() => setCollapsed(true)} aria-label={t("collapseNavigation")} className="grid size-10 shrink-0 place-items-center rounded-lg text-[var(--color-text-secondary)] outline-none hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"><ChevronLeft aria-hidden="true" size={18}/></button>}
        {collapsed && <button type="button" onClick={() => setCollapsed(false)} aria-label={t("expandNavigation")} className="absolute right-[-1.25rem] top-20 z-50 grid size-10 place-items-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] shadow-sm focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"><ChevronRight aria-hidden="true" size={15}/></button>}
      </div>
      <nav aria-label={t("primaryNavigation")} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2"><GroupedLinks groups={groups.filter((group) => group.id !== "profile")} collapsed={collapsed}/></nav>
      <div className={`mt-4 shrink-0 border-t border-[var(--color-border)] pt-3 ${collapsed ? "" : "px-1"}`}><UserNavigation collapsed={collapsed}/></div>
    </aside>
    {drawerOpen && <Drawer groups={groups.filter((group) => group.id !== "profile")} onClose={closeDrawer} label={t("primaryNavigation")}/>}
    <MobileNavigation groups={groups}/>
    <div className={`min-h-dvh transition-[padding] duration-[var(--motion-duration-standard)] ease-[var(--motion-easing-standard)] ${collapsed ? "xl:pl-[5.25rem]" : "xl:pl-64"}`}>
      <header className="sticky top-0 z-40 flex min-h-16 items-center justify-between border-b border-[var(--color-border)]/75 bg-[var(--color-surface)]/92 shadow-[0_2px_12px_rgb(46_61_97_/_0.035)] gap-1 px-3 pt-[env(safe-area-inset-top)] backdrop-blur sm:px-6 xl:px-8">
        <div className="flex min-w-0 items-center gap-1 sm:gap-3">
          <button type="button" ref={drawerTriggerRef} className="grid size-11 shrink-0 place-items-center rounded-xl text-[var(--color-text-secondary)] outline-none hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] xl:hidden" aria-label={t("openNavigation")} aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}><Menu aria-hidden="true" size={20}/></button>
          <div className="min-w-0">
            <div className="hidden items-center gap-1 text-xs text-[var(--color-text-muted)] sm:flex">
              {breadcrumbs.map((crumb, index) => <span key={`${crumb.path ?? crumb.labelKey}-${index}`} className="flex items-center gap-1">{index > 0 && <ChevronRight aria-hidden="true" size={12} />}{crumb.path ? <button type="button" onClick={() => navigate(crumb.path!)} className="rounded px-1 py-0.5 outline-none hover:text-[var(--color-text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]">{t(crumb.labelKey)}</button> : <span>{t(crumb.labelKey)}</span>}</span>)}
            </div>
            <p className="truncate text-sm font-semibold text-[var(--color-text-primary)] sm:hidden">{t(breadcrumbs.at(-1)?.labelKey ?? "brand")}</p>
            <p className="hidden text-xs text-[var(--color-text-secondary)] sm:mt-0.5 sm:block">{t("today")}</p>
          </div>
        </div>
        <div className="flex items-center gap-1 sm:gap-2"><GlobalSearch/><AccountActions showNotifications={showAlerts}/></div>
      </header>
      <main className="min-w-0 p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-6 md:pb-8 xl:p-8">
        <div key={location.pathname} className="page-transition"><Outlet/></div>
      </main>
    </div>
  </div>;
}
