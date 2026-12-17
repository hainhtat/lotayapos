import { describe, expect, it } from "vitest";
import {
  allAuthorizedDestinations,
  authorizedGroups,
  breadcrumbsForPath,
  destinationMatchesLocation,
  canAccessRoute,
  NAVIGATION_GROUPS,
  roleHome,
  ROUTE_ACCESS,
  type AppRole,
} from "./navigation";

const roles: AppRole[] = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE", "DISPATCHER", "AUDITOR", "RIDER"];

describe("canonical navigation metadata", () => {
  it("keeps every visible destination inside the same role's client route access", () => {
    for (const role of roles) {
      const destinations = authorizedGroups(role).flatMap((group) => group.destinations);
      for (const destination of destinations) {
        expect(canAccessRoute(role, destination.path, destination.search, destination.hash), `${role} -> ${destination.path}`).toBe(true);
      }
    }
  });

  it("keeps Dispatcher out of finance and reports and isolates Rider from the ERP shell", () => {
    const dispatcherDestinations = allAuthorizedDestinations("DISPATCHER");
    expect(dispatcherDestinations.some(({ path }) => path.startsWith("/finance"))).toBe(false);
    expect(dispatcherDestinations.some(({ path }) => path === "/reports")).toBe(false);
    expect(canAccessRoute("DISPATCHER", "/reports")).toBe(false);
    expect(allAuthorizedDestinations("RIDER")).toEqual([]);
    expect(roleHome("RIDER")).toBe("/rider-app");
    expect(canAccessRoute("RIDER", "/")).toBe(false);
  });

  it("restricts Auditor finance deep links that invoke forbidden settlement APIs", () => {
    expect(canAccessRoute("AUDITOR", "/finance")).toBe(true);
    expect(canAccessRoute("AUDITOR", "/finance/settlements")).toBe(false);
    expect(canAccessRoute("AUDITOR", "/finance/settlements", "", "#os-pending-returns")).toBe(true);
    expect(canAccessRoute("AUDITOR", "/finance/settlements", "", "#rider-outstanding")).toBe(false);
    expect(canAccessRoute("AUDITOR", "/finance", "?tab=settlements")).toBe(true);
    expect(canAccessRoute("AUDITOR", "/finance", "?tab=settlements", "#os-pending-returns")).toBe(true);
    expect(canAccessRoute("AUDITOR", "/finance", "?tab=settlements", "#os-settlements")).toBe(false);
    expect(canAccessRoute("AUDITOR", "/finance", "", "#rider-outstanding")).toBe(false);
    expect(canAccessRoute("AUDITOR", "/finance/rider-compensation-rules")).toBe(true);
  });

  it("matches Finance overview and query/hash destinations without activating siblings", () => {
    const finance = NAVIGATION_GROUPS.find(({ id }) => id === "finance")!;
    const osAccounts = finance.destinations.find(({ id }) => id === "os-accounts")!;
    const wallets = finance.destinations.find(({ id }) => id === "wallets")!;
    const riderAccounts = finance.destinations.find(({ id }) => id === "rider-accounts")!;
    const pendingReturns = { pathname: "/finance", search: "?tab=settlements", hash: "#os-pending-returns" };
    const defaultOverview = { pathname: "/finance", search: "", hash: "" };
    const riderOutstanding = { pathname: "/finance/settlements", search: "?tab=settlements", hash: "#rider-outstanding" };

    expect(destinationMatchesLocation(defaultOverview, wallets)).toBe(true);
    expect(destinationMatchesLocation(defaultOverview, osAccounts)).toBe(false);
    expect(destinationMatchesLocation(pendingReturns, osAccounts)).toBe(true);
    expect(destinationMatchesLocation(pendingReturns, wallets)).toBe(false);
    expect(destinationMatchesLocation(riderOutstanding, riderAccounts)).toBe(true);
    expect(breadcrumbsForPath("/finance").map(({ labelKey }) => labelKey)).toEqual(["navFinance", "walletsDayClose"]);
    expect(breadcrumbsForPath("/finance", "?tab=settlements", "#os-pending-returns").map(({ labelKey }) => labelKey)).toEqual(["navFinance", "osAccounts"]);
    expect(breadcrumbsForPath("/finance/settlements", "", "#os-pending-returns").map(({ labelKey }) => labelKey)).toEqual(["navFinance", "osAccounts"]);
  });

  it("maps nested destinations and batch details into their navigation hierarchy", () => {
    expect(breadcrumbsForPath("/operations/dispatch").map(({ labelKey }) => labelKey)).toEqual(["navWork", "dispatchQueue"]);
    expect(breadcrumbsForPath("/finance/transactions").map(({ labelKey }) => labelKey)).toEqual(["navFinance", "transactionsLedger"]);
    expect(breadcrumbsForPath("/batches/batch-7").map(({ labelKey }) => labelKey)).toEqual(["navWork", "allBatches"]);
    expect(breadcrumbsForPath("/").map(({ labelKey }) => labelKey)).toEqual(["home"]);
  });

  it("groups Reports and Settings under More and keeps Settings deep routes highlighted", () => {
    const more = authorizedGroups("SUPERADMIN").find(({ id }) => id === "more");
    expect(more?.destinations.map(({ id }) => id)).toEqual(["reports", "settings"]);
    const settings = more?.destinations.find(({ id }) => id === "settings");
    const finance = authorizedGroups("FINANCE").find(({ id }) => id === "finance");
    expect(finance?.destinations.some(({ path }) => path === "/finance/rider-compensation-rules")).toBe(false);
    expect(NAVIGATION_GROUPS.find(({ id }) => id === "finance")?.destinations.find(({ id }) => id === "compensation")?.showInNavigation).toBe(false);
    expect(canAccessRoute("FINANCE", "/finance/rider-compensation-rules")).toBe(true);
    expect(settings?.id).toBe("settings");
    expect(destinationMatchesLocation({ pathname: "/settings/users", search: "", hash: "" }, settings!)).toBe(true);
    expect(NAVIGATION_GROUPS.map(({ id }) => id)).toEqual(["home", "work", "finance", "more", "profile"]);
  });

  it("uses the route list as the authorized client route contract for all six roles", () => {
    for (const { path, roles: allowedRoles } of ROUTE_ACCESS) {
      for (const role of allowedRoles) {
        if (path === "/finance/settlements" && role === "AUDITOR") continue;
        const testPath = path === "/batches/:id" ? "/batches/sample-id" : path;
        expect(canAccessRoute(role, testPath), `${role} should access ${path}`).toBe(true);
      }
      for (const role of roles.filter((candidate) => !allowedRoles.includes(candidate))) {
        const testPath = path === "/batches/:id" ? "/batches/sample-id" : path;
        expect(canAccessRoute(role, testPath), `${role} should not access ${path}`).toBe(false);
      }
    }

    const groups = NAVIGATION_GROUPS.map(({ id }) => id);
    expect(groups).toEqual(["home", "work", "finance", "more", "profile"]);
  });
});
