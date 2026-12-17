import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { AppShell } from "./app-shell";

const authState = vi.hoisted(() => ({ role: "OPERATIONS_MANAGER", logout: vi.fn() }));

vi.mock("@/lib/api", () => ({ api: () => Promise.resolve({ data: [] }) }));

vi.mock("@/app/auth", () => ({
  useAuth: () => ({
    user: { id: "user-1", name: "Ops", email: "ops@example.com", role: authState.role },
    logout: authState.logout,
  }),
}));

vi.mock("@/app/theme", () => ({
  useTheme: () => ({ mode: "light", resolved: "light", toggle: vi.fn() }),
}));

describe("AppShell operations navigation", () => {
  beforeEach(() => {
    authState.role = "OPERATIONS_MANAGER";
    authState.logout.mockReset();
    void i18n.changeLanguage("en");
  });

  afterEach(() => {
    void i18n.changeLanguage("en");
  });

  it("exposes the focused operations workspaces as primary nav items", () => {
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(nav.querySelector('a[href="/operations/batches"]')).toHaveTextContent("All batches");
    expect(nav.querySelector('a[href="/operations/dispatch"]')).toHaveTextContent("Dispatch queue");
    expect(nav.querySelector('a[href="/operations/returns"]')).toHaveTextContent("Return to OS");
    expect(nav.querySelector('a[href="/operations/review"]')).toHaveTextContent("Operations review");
    expect(nav.querySelector('a[href="/operations"]')).toBeNull();
  });

  it("collapses inactive navigation groups and keeps the active route group expanded", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/operations/dispatch"]}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    const finance = within(nav).getByRole("button", { name: "Finance" });
    expect(finance).toHaveAttribute("aria-expanded", "true");
    await user.click(finance);
    expect(finance).toHaveAttribute("aria-expanded", "false");
    expect(within(nav).queryByRole("link", { name: "Rider pay rules" })).toBeNull();

    const work = within(nav).getByRole("button", { name: "Work" });
    expect(work).toBeDisabled();
    expect(work).toHaveAttribute("aria-expanded", "true");
    const activeLink = within(nav).getByRole("link", { name: "Dispatch queue" });
    expect(activeLink).toBeInTheDocument();
    expect(activeLink).toHaveAttribute("aria-current", "page");
    expect(activeLink.className).toContain("bg-[var(--color-brand-subtle)]");
  });

  it("places Reports and Settings in the compact More group and auto-expands it on Settings routes", () => {
    render(
      <MemoryRouter initialEntries={["/settings/riders"]}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    const more = within(nav).getByRole("button", { name: "More" });
    expect(more).toBeDisabled();
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(within(nav).getByRole("link", { name: "Reports" })).toBeInTheDocument();
    const settings = within(nav).getByRole("link", { name: "Settings" });
    expect(settings).toHaveAttribute("aria-current", "page");
    expect(within(nav).queryByRole("link", { name: "Rider pay rules" })).not.toBeInTheDocument();
  });

  it("shows one clickable profile identity and one icon-only Log out action in the sidebar", async () => {
    const user = userEvent.setup();
    function CurrentLocation() { return <output data-testid="current-location">{useLocation().pathname}</output>; }
    render(
      <MemoryRouter initialEntries={["/"]}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell /><CurrentLocation />
      </QueryClientProvider></MemoryRouter>,
    );

    const header = screen.getByRole("banner");
    expect(within(header).queryByText("Ops")).not.toBeInTheDocument();
    expect(within(header).queryByRole("button", { name: "Log out" })).not.toBeInTheDocument();
    const profileArea = screen.getByRole("region", { name: "Profile" });
    expect(within(profileArea).getByText("Ops")).toBeInTheDocument();
    expect(within(profileArea).getByText("OPERATIONS MANAGER")).toBeInTheDocument();
    expect(within(profileArea).getAllByText("Ops")).toHaveLength(1);
    expect(within(profileArea).getAllByRole("link")).toHaveLength(1);
    expect(within(profileArea).getAllByRole("button", { name: "Log out" })).toHaveLength(1);
    const profileLink = within(profileArea).getByRole("link", { name: /Profile/ });
    expect(profileLink).toHaveTextContent("Ops");
    await user.click(profileLink);
    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent("/profile"));
    await user.click(within(profileArea).getByRole("button", { name: "Log out" }));
    expect(authState.logout).toHaveBeenCalledOnce();
  });

  it("keeps Profile and Log out recognizable and accessible when the sidebar is collapsed", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Collapse navigation" }));
    const profile = screen.getByRole("link", { name: /Profile/ });
    const logout = screen.getByRole("button", { name: "Log out" });
    expect(profile).toHaveAttribute("title", "Profile · Ops · OPERATIONS MANAGER");
    expect(logout).toHaveAttribute("title", "Log out");
    expect(profile).toHaveClass("size-10");
    expect(logout).toHaveClass("size-10");
    expect(screen.getAllByRole("link", { name: /Profile/ })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Log out" })).toHaveLength(1);
  });

  it("opens global search with the keyboard and navigates to an authorized page result", async () => {
    const user = userEvent.setup();
    function CurrentLocation() { return <output data-testid="current-location">{useLocation().pathname}</output>; }
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell /><CurrentLocation />
      </QueryClientProvider></MemoryRouter>,
    );

    await user.keyboard("{Control>}k{/Control}");
    const input = await screen.findByRole("searchbox", { name: /search pages, parcels, and batches/i });
    await user.type(input, "dispatch");
    const result = await screen.findByRole("button", { name: /dispatch queue/i });
    expect(result).toBeEnabled();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent("/operations/dispatch"));
    expect(screen.queryByRole("dialog", { name: "Search" })).not.toBeInTheDocument();
  });

  it("puts authorized destinations in mobile More and keeps full labels", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    const mobileNavigation = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(within(mobileNavigation).getByRole("link", { name: "Work" })).toHaveAttribute("href", "/operations/dispatch");
    expect(within(mobileNavigation).getByRole("link", { name: "Finance" })).toHaveAttribute("href", "/finance");
    const trigger = within(mobileNavigation).getByRole("button", { name: "Open more destinations" });
    await user.click(trigger);
    const sheet = screen.getByRole("dialog", { name: "More destinations" });
    expect(within(sheet).getByRole("button", { name: "Close more destinations" })).toHaveFocus();

    const more = screen.getByRole("navigation", { name: "More destinations" });
    expect(within(more).getByRole("link", { name: "Return to OS" })).toBeInTheDocument();
    expect(within(more).getByRole("link", { name: "Operations review" })).toBeInTheDocument();
    expect(within(more).getByRole("link", { name: "Settings" })).toBeInTheDocument();
    const profileArea = within(sheet).getByRole("region", { name: "Profile" });
    expect(within(profileArea).getByRole("link", { name: /Profile/ })).toBeInTheDocument();
    expect(within(profileArea).getByRole("button", { name: "Log out" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(sheet).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("does not surface finance, reports, or review destinations to Dispatcher", async () => {
    const user = userEvent.setup();
    authState.role = "DISPATCHER";
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    const desktop = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(within(desktop).queryByRole("link", { name: "Finance" })).toBeNull();
    expect(within(desktop).queryByRole("link", { name: "Reports" })).toBeNull();
    const mobile = screen.getByRole("navigation", { name: "Mobile navigation" });
    await user.click(within(mobile).getByRole("button", { name: "Open more destinations" }));
    const more = screen.getByRole("navigation", { name: "More destinations" });
    expect(within(more).queryByRole("link", { name: "Finance" })).toBeNull();
    expect(within(more).queryByRole("link", { name: "Reports" })).toBeNull();
    expect(within(more).queryByRole("link", { name: "Operations review" })).toBeNull();
  });

  it("does not expose the forbidden settlement panel to Auditor", async () => {
    const user = userEvent.setup();
    authState.role = "AUDITOR";
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    const mobile = screen.getByRole("navigation", { name: "Mobile navigation" });
    await user.click(within(mobile).getByRole("button", { name: "Open more destinations" }));
    const more = screen.getByRole("navigation", { name: "More destinations" });
    expect(within(more).getByRole("link", { name: "OS accounts" })).toHaveAttribute("href", "/finance?tab=settlements#os-pending-returns");
    expect(within(more).queryByRole("link", { name: "Rider accounts" })).toBeNull();
    expect(within(more).getByRole("link", { name: /transactions & ledger/i })).toBeInTheDocument();
  });


  it("closes the tablet drawer with Escape and restores focus to its trigger", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Primary navigation" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Close navigation" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Primary navigation" })).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("keeps the collapsed sidebar expansion control at a 40px target", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Collapse navigation" }));
    expect(screen.getByRole("button", { name: "Expand navigation" })).toHaveClass("size-10", "top-20", "z-50");
  });

  it("keeps Finance OS Accounts reachable from More with its safe deep link", async () => {
    const user = userEvent.setup();
    authState.role = "FINANCE";
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    const mobile = screen.getByRole("navigation", { name: "Mobile navigation" });
    await user.click(within(mobile).getByRole("button", { name: "Open more destinations" }));
    const more = screen.getByRole("navigation", { name: "More destinations" });
    expect(within(more).getByRole("link", { name: "OS accounts" })).toHaveAttribute("href", "/finance?tab=settlements#os-pending-returns");
    expect(within(more).getByRole("link", { name: "Rider accounts" })).toHaveAttribute("href", "/finance/settlements?tab=settlements#rider-outstanding");
  });

  it("keeps the mobile section label readable after switching to Myanmar", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppShell />
      </QueryClientProvider></MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Language" }));
    const mobileNavigation = await screen.findByRole("navigation", { name: "မိုဘိုင်း မီနူး" });
    expect(within(mobileNavigation).getByRole("link", { name: "လုပ်ငန်း" })).toHaveAttribute("href", "/operations/dispatch");
  });
});
