import {
  Activity,
  Archive,
  BarChart3,
  BadgeDollarSign,
  ClipboardList,
  Layers,
  LayoutDashboard,
  Package,
  RotateCcw,
  Settings,
  UserRound,
  WalletCards,
  type LucideIcon,
} from "lucide-react";

export type AppRole = "SUPERADMIN" | "OPERATIONS_MANAGER" | "FINANCE" | "DISPATCHER" | "AUDITOR" | "RIDER";
export type NavigationGroupId = "home" | "work" | "finance" | "more" | "profile";

export interface NavigationAlias { path: string; search?: string; hash?: string; }

export interface NavigationDestination {
  id: string;
  path: string;
  labelKey: string;
  icon: LucideIcon;
  roles: readonly AppRole[];
  /** Search/hash are preserved as part of the destination contract. */
  search?: string;
  hash?: string;
  /** False when a route exists only to preserve a direct URL. */
  showInNavigation?: boolean;
  aliases?: readonly NavigationAlias[];
  dynamicMatch?: "batch-detail";
}

export interface NavigationGroup {
  id: NavigationGroupId;
  labelKey: string;
  destinations: readonly NavigationDestination[];
}

const ERP_ROLES = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE", "DISPATCHER", "AUDITOR"] as const satisfies readonly AppRole[];
const OPERATIONS = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE", "DISPATCHER"] as const satisfies readonly AppRole[];
const REVIEW_ROLES = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE"] as const satisfies readonly AppRole[];
const FINANCE_READERS = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE", "AUDITOR"] as const satisfies readonly AppRole[];
const FINANCE_SETTLEMENTS = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE"] as const satisfies readonly AppRole[];
const REPORT_ROLES = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE", "AUDITOR"] as const satisfies readonly AppRole[];
const SETTINGS_ROLES = ["SUPERADMIN", "OPERATIONS_MANAGER"] as const satisfies readonly AppRole[];
const PROFILE_ROLES = ERP_ROLES;

export const NAVIGATION_GROUPS: readonly NavigationGroup[] = [
  { id: "home", labelKey: "navHome", destinations: [{ id: "home", path: "/", labelKey: "home", icon: LayoutDashboard, roles: ERP_ROLES }] },
  {
    id: "work", labelKey: "navWork", destinations: [
      { id: "batches", path: "/operations/batches", labelKey: "allBatches", icon: Layers, roles: OPERATIONS, aliases: [{ path: "/batches/:id" }], dynamicMatch: "batch-detail" },
      { id: "dispatch", path: "/operations/dispatch", labelKey: "dispatchQueue", icon: Package, roles: ERP_ROLES },
      { id: "returns", path: "/operations/returns", labelKey: "returnToOs", icon: RotateCcw, roles: ERP_ROLES },
      { id: "review", path: "/operations/review", labelKey: "operationsReview", icon: ClipboardList, roles: REVIEW_ROLES },
      { id: "operations-redirect", path: "/operations", labelKey: "navWork", icon: Package, roles: ERP_ROLES, showInNavigation: false },
    ],
  },
  {
    id: "finance", labelKey: "navFinance", destinations: [
      // SettlementWorkspaces mixes readable account statements with APIs that deny Auditor.
      { id: "os-accounts", path: "/finance", search: "?tab=settlements#os-pending-returns", labelKey: "osAccounts", icon: Archive, roles: FINANCE_READERS, aliases: [{ path: "/finance/settlements", hash: "#os-pending-returns" }] },
      { id: "rider-accounts", path: "/finance/settlements", search: "?tab=settlements#rider-outstanding", labelKey: "riderAccounts", icon: UserRound, roles: FINANCE_SETTLEMENTS },
      { id: "wallets", path: "/finance", labelKey: "walletsDayClose", icon: WalletCards, roles: FINANCE_READERS },
      { id: "transactions", path: "/finance/transactions", labelKey: "transactionsLedger", icon: Activity, roles: FINANCE_READERS, aliases: [{ path: "/finance", search: "?tab=transactions" }] },
      // Keep this route in the authorization contract for direct links and old bookmarks,
      // while exposing it from rider management instead of as a primary Finance item.
      { id: "compensation", path: "/finance/rider-compensation-rules", labelKey: "compRulesTitle", icon: BadgeDollarSign, roles: FINANCE_READERS, showInNavigation: false },
      { id: "finance-overview-alias", path: "/finance/overview", labelKey: "walletsDayClose", icon: WalletCards, roles: FINANCE_READERS, showInNavigation: false },
      { id: "finance-expenses-alias", path: "/finance/expenses", labelKey: "walletsDayClose", icon: WalletCards, roles: FINANCE_SETTLEMENTS, showInNavigation: false },
    ],
  },
  {
    id: "more", labelKey: "navMore", destinations: [
      { id: "reports", path: "/reports", labelKey: "reports", icon: BarChart3, roles: REPORT_ROLES },
      { id: "settings", path: "/settings/locations", labelKey: "settings", icon: Settings, roles: SETTINGS_ROLES },
      { id: "settings-redirect", path: "/settings", labelKey: "settings", icon: Settings, roles: SETTINGS_ROLES, showInNavigation: false },
      { id: "settings-shops", path: "/settings/shops", labelKey: "settingsShops", icon: Archive, roles: SETTINGS_ROLES, showInNavigation: false },
      { id: "settings-riders", path: "/settings/riders", labelKey: "settingsRiders", icon: UserRound, roles: SETTINGS_ROLES, showInNavigation: false },
      { id: "settings-reasons", path: "/settings/reason-codes", labelKey: "settingsReasonCodes", icon: ClipboardList, roles: SETTINGS_ROLES, showInNavigation: false },
      { id: "settings-users", path: "/settings/users", labelKey: "settingsUsers", icon: UserRound, roles: ["SUPERADMIN"], showInNavigation: false },
    ],
  },
  { id: "profile", labelKey: "navProfile", destinations: [{ id: "profile", path: "/profile", labelKey: "profile", icon: UserRound, roles: PROFILE_ROLES }] },
] as const;

function collectRouteAccess() {
  const routes = new Map<string, AppRole[]>();
  const add = (path: string, roles: readonly AppRole[]) => {
    const current = routes.get(path) ?? [];
    routes.set(path, [...new Set([...current, ...roles])]);
  };
  for (const group of NAVIGATION_GROUPS) {
    for (const destination of group.destinations) {
      add(destination.path, destination.roles);
      for (const alias of destination.aliases ?? []) add(alias.path, destination.roles);
    }
  }
  return [...routes].map(([path, roles]) => ({ path, roles }));
}

/** Route permissions are derived from the same metadata that drives navigation. */
export const ROUTE_ACCESS = collectRouteAccess();

export function authorizedGroups(role: string | undefined): NavigationGroup[] {
  return NAVIGATION_GROUPS.map((group) => ({
    ...group,
    destinations: group.destinations.filter((destination) => destination.showInNavigation !== false && destination.roles.includes(role as AppRole)),
  })).filter((group) => group.destinations.length > 0);
}

export function allAuthorizedDestinations(role: string | undefined): NavigationDestination[] {
  return NAVIGATION_GROUPS.flatMap((group) => group.destinations.filter((destination) => destination.roles.includes(role as AppRole)));
}

function routeMatches(routePath: string, pathname: string) {
  if (routePath === "/batches/:id") return /^\/batches\/[^/]+$/.test(pathname);
  return routePath === pathname;
}

export function canAccessRoute(role: string | undefined, path: string, _search = "", hash = "") {
  if (!role || role === "RIDER") return false;
  // Preserve the old pending-return deep link, but never grant Auditor access to the
  // mixed settlement workspace on that route.
  if (role === "AUDITOR" && path === "/finance/settlements") return hash === "#os-pending-returns";
  const route = ROUTE_ACCESS.filter(({ path: routePath }) => routeMatches(routePath, path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!route?.roles.includes(role as AppRole)) return false;
  // The Auditor's settlement tab is a read-only pending-return list. Other deep links
  // mount panels whose API permissions do not include Auditor.
  if (role === "AUDITOR" && path === "/finance" && ["#os-settlements", "#rider-outstanding"].includes(hash)) return false;
  return true;
}

function expectedTarget(target: { search?: string; hash?: string }) {
  const parsed = new URL(`${target.search ?? ""}${target.hash ?? ""}`, "https://lotaya.invalid");
  return { searchParams: parsed.searchParams, hash: parsed.hash };
}

export function destinationMatchesLocation(location: { pathname: string; search: string; hash: string }, destination: NavigationDestination) {
  const targets = [{ path: destination.path, search: destination.search, hash: destination.hash }, ...(destination.aliases ?? [])];
  return targets.some((target) => {
    const pathMatches = target.path === location.pathname || (destination.id === "settings" && location.pathname.startsWith("/settings/")) || (destination.dynamicMatch === "batch-detail" && /^\/batches\/[^/]+$/.test(location.pathname) && target.path === "/batches/:id");
    if (!pathMatches) return false;
    const expected = expectedTarget(target);
    const current = new URLSearchParams(location.search);
    for (const [key, value] of expected.searchParams) if (current.get(key) !== value) return false;
    if (expected.hash && expected.hash !== location.hash) return false;
    // The unqualified /finance item is the default overview. Query-selected tabs
    // have their own metadata entries and must not light the overview destination.
    if (destination.id === "wallets") {
      const tab = current.get("tab");
      if (tab === "settlements" || tab === "transactions") return false;
      if (["#os-settlements", "#os-pending-returns", "#rider-outstanding"].includes(location.hash)) return false;
    }
    return true;
  });
}

export function breadcrumbsForPath(pathname: string, search = "", hash = ""): { labelKey: string; path?: string }[] {
  if (!pathname || pathname === "/") return [{ labelKey: "home", path: "/" }];
  const location = { pathname, search, hash };
  const destinations = NAVIGATION_GROUPS.flatMap((group) => group.destinations.map((destination) => ({ group, destination })));
  const match = destinations.filter(({ destination }) => destinationMatchesLocation(location, destination))
    .sort((a, b) => b.destination.path.length - a.destination.path.length)[0];
  if (pathname.startsWith("/batches/")) return [{ labelKey: "navWork" }, { labelKey: "allBatches", path: "/operations/batches" }];
    if (!match) {
    const group = pathname.startsWith("/finance") ? "navFinance" : pathname.startsWith("/settings") ? "navSettings" : "navWork";
    return [{ labelKey: group }];
  }
  const crumbs = [{ labelKey: match.group.labelKey }, { labelKey: match.destination.labelKey, path: match.destination.path }];
  return crumbs.filter((crumb, index) => index === 0 || crumb.labelKey !== crumbs[0].labelKey);
}

export function roleHome(role: string | undefined) {
  if (role === "RIDER") return "/rider-app";
  if (role === "FINANCE" || role === "AUDITOR") return "/finance";
  return "/";
}
