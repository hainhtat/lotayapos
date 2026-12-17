import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { GlobalSearch } from "./global-search";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  role: "SUPERADMIN",
  user: { id: "user-1", name: "Ops User", email: "ops@example.com", role: "SUPERADMIN" },
}));

vi.mock("@/lib/api", () => ({ api: (...args: unknown[]) => mocks.api(...args) }));
vi.mock("@/app/auth", () => ({ useAuth: () => ({ user: { ...mocks.user, role: mocks.role } }) }));

function CurrentLocation() {
  const location = useLocation();
  return <output data-testid="current-location">{`${location.pathname}${location.search}`}</output>;
}

function renderSearch() {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <GlobalSearch />
        <CurrentLocation />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("GlobalSearch parcel results", () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.role = "SUPERADMIN";
  });

  it("distinguishes the tracking number from OS Order ID and shows customer, township, and status", async () => {
    const user = userEvent.setup();
    mocks.api.mockImplementation((path: string) => Promise.resolve({ data: path.startsWith("/parcels") ? [{ trackingNumber: "LTY-014", orderId: "112", customerName: "hha", township: "Dagon Myothit (North)", status: "ASSIGNED" }] : [] }));
    renderSearch();

    await user.click(screen.getByRole("button", { name: "Open global search" }));
    await user.type(screen.getByRole("searchbox", { name: /search pages, parcels, and batches/i }), "LTY-014");
    const result = await screen.findByRole("button", { name: /LTY-014/ });
    expect(result).toHaveTextContent("OS Order ID: 112");
    expect(result).toHaveTextContent("Customer: hha");
    expect(result).toHaveTextContent("Dagon Myothit (North)");
    expect(result).toHaveTextContent("Assigned");

    await user.click(result);
    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent("/operations/dispatch?q=LTY-014"));
  });

  it("keeps results scannable when optional order, customer, and township values are missing", async () => {
    const user = userEvent.setup();
    mocks.api.mockImplementation((path: string) => Promise.resolve({ data: path.startsWith("/parcels") ? [{ trackingNumber: "LTY-015", orderId: null, customerName: "", township: null, status: "CREATED" }] : [] }));
    renderSearch();

    await user.click(screen.getByRole("button", { name: "Open global search" }));
    await user.type(screen.getByRole("searchbox", { name: /search pages, parcels, and batches/i }), "LTY-015");
    const result = await screen.findByRole("button", { name: /LTY-015/ });
    expect(result).toHaveTextContent("OS Order ID: —");
    expect(result).not.toHaveTextContent("Customer:");
    expect(result).not.toHaveTextContent("Township:");
    expect(result).toHaveTextContent("Created");
  });

  it("preserves arrow navigation, Enter to open, and Escape to close", async () => {
    const user = userEvent.setup();
    mocks.api.mockImplementation((path: string) => Promise.resolve({ data: path.startsWith("/parcels") ? [
      { trackingNumber: "LTY-014", orderId: "112", customerName: "First", status: "ASSIGNED" },
      { trackingNumber: "LTY-015", orderId: "113", customerName: "Second", status: "CREATED" },
    ] : [] }));
    renderSearch();

    await user.click(screen.getByRole("button", { name: "Open global search" }));
    const input = screen.getByRole("searchbox", { name: /search pages, parcels, and batches/i });
    await user.type(input, "LTY");
    await screen.findByRole("button", { name: /LTY-015/ });
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent("/operations/dispatch?q=LTY-015"));

    await user.click(screen.getByRole("button", { name: "Open global search" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Search" })).not.toBeInTheDocument();
  });
});
