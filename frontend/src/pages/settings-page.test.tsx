import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import "@/i18n";
import { SettingsPage, type SettingsSection } from "./settings-page";

const apiMock = vi.hoisted(() => vi.fn());
const notifySuccessMock = vi.hoisted(() => vi.fn());
const authRoleMock = vi.hoisted(() => ({ role: "OPERATIONS_MANAGER" }));
vi.mock("@/lib/api", () => ({ api: apiMock }));
vi.mock("@/lib/notifications", () => ({ notifySuccess: notifySuccessMock }));
vi.mock("@/app/auth", () => ({ useAuth: () => ({ user: { id: "admin-1", role: authRoleMock.role } }) }));

function renderPage(section: SettingsSection) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={[`/settings/${section}`]}><QueryClientProvider client={client}><SettingsPage section={section} /></QueryClientProvider></MemoryRouter>);
}

describe("SettingsPage", () => {
  beforeEach(() => { authRoleMock.role = "OPERATIONS_MANAGER"; notifySuccessMock.mockReset(); apiMock.mockImplementation((path: string) => {
    if (path === "/master-data?includeRiders=false") return Promise.resolve({ data: { hubs: [{ id: "hub-1", name: "Main Hub" }], shops: [], zones: [], riders: [] } });
    if (path.startsWith("/master-data/riders?")) return Promise.resolve({ data: { items: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 } } });
    if (path === "/master-data/locations/townships") return Promise.resolve({ data: [] });
    if (path === "/master-data/reason-codes") return Promise.resolve({ data: [{ id: "reason-1", code: "NO_ANSWER", labelEn: "No answer", labelMy: "မကိုင်", outcome: "FAILED", noteRequired: false, active: true }] });
    return Promise.resolve({ data: { id: "new" } });
  }); });

  it("opens the rider creation dialog, validates it, creates the rider, and refreshes the table", async () => {
    let created = false;
    apiMock.mockImplementation((path: string, options?: { method?: string }) => {
      if (path === "/master-data?includeRiders=false") return Promise.resolve({ data: { hubs: [{ id: "hub-1", name: "Main Hub" }], shops: [], zones: [], riders: [] } });
      if (path.startsWith("/master-data/riders?")) { const items = created ? [{ id: "new-rider", user: { name: "New Rider", username: "new.rider", email: "rider@example.com" }, hubId: "hub-1", hub: { name: "Main Hub" }, payModel: "PERCENTAGE", commissionRateBps: 4000 }] : []; return Promise.resolve({ data: { items, pagination: { page: 1, pageSize: 10, total: items.length, totalPages: items.length ? 1 : 0 } } }); }
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [] });
      if (path === "/master-data/riders" && options?.method === "POST") { created = true; return Promise.resolve({ data: { id: "new-rider" } }); }
      return Promise.resolve({ data: { id: "new" } });
    });
    renderPage("riders");
    const add = await screen.findByRole("button", { name: "Add Rider" });
    expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
    fireEvent.click(add);
    const dialog = await screen.findByRole("dialog", { name: "Add Rider" });
    const create = within(dialog).getByRole("button", { name: "Create Rider" });
    expect(create).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "New Rider" } });
    fireEvent.change(within(dialog).getByLabelText("Email address"), { target: { value: "rider@example.com" } });
    fireEvent.change(within(dialog).getByLabelText("Password"), { target: { value: "password123" } });
    fireEvent.change(within(dialog).getByLabelText("Hub"), { target: { value: "hub-1" } });
    expect(create).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Username"), { target: { value: "new.rider" } });
    expect(create).toBeEnabled();
    fireEvent.click(create);
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/master-data/riders", {
      method: "POST",
      body: JSON.stringify({ name: "New Rider", username: "new.rider", email: "rider@example.com", password: "password123", hubId: "hub-1", payModel: "PERCENTAGE", commissionRateBps: 4000, monthlySalary: 0 }),
    }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add Rider" })).not.toBeInTheDocument());
    expect(await screen.findByText("New Rider")).toBeInTheDocument();
    expect(notifySuccessMock).toHaveBeenCalledWith("Saved successfully");
  });

  it("keeps operations manager rider creation free of compensation configuration and global fee editing", async () => {
    renderPage("riders");
    fireEvent.click(await screen.findByRole("button", { name: "Add Rider" }));
    expect(await screen.findByRole("dialog", { name: "Add Rider" })).toBeVisible();
    expect(screen.queryByRole("combobox", { name: "Search townships" })).not.toBeInTheDocument();
    expect(screen.queryByText("Global township delivery fees")).not.toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalledWith("/master-data/locations/townships/delivery-fees/bulk", expect.anything());
  });

  it("keeps customer delivery fee management in Locations & Fees", async () => {
    apiMock.mockImplementation((path: string, options?: { method?: string; body?: string }) => {
      if (path === "/master-data?includeRiders=false") return Promise.resolve({ data: { hubs: [], shops: [], zones: [], riders: [] } });
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [{ id: "township-a", nameEn: "Township A", nameMy: null, deliveryFee: 4000, district: { nameEn: "District", regionState: { nameEn: "Region" } } }] });
      if (path === "/master-data/locations/townships/delivery-fees" && options?.method === "PATCH") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });
    renderPage("locations");
    await screen.findByRole("heading", { name: "Township delivery fees" });
    fireEvent.click(screen.getByLabelText(/Select townships/));
    fireEvent.change(screen.getByLabelText("Delivery fee"), { target: { value: "4500" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply delivery fee" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/master-data/locations/townships/delivery-fees", {
      method: "PATCH",
      body: JSON.stringify({ townshipIds: ["township-a"], deliveryFee: 4500 }),
    }));
  });

  it("searches and paginates riders without loading them through the master-data list", async () => {
    const allRiders = Array.from({ length: 12 }, (_, index) => ({
      id: `rider-${index + 1}`,
      user: { name: index === 11 ? "Zoe Rider" : `Rider ${String(index + 1).padStart(2, "0")}`, username: `rider${index + 1}`, email: `rider${index + 1}@example.com` },
      hubId: index === 11 ? "hub-b" : "hub-a",
      hub: { name: index === 11 ? "South Hub" : "North Hub" },
      payModel: "PERCENTAGE" as const,
      commissionRateBps: 4000,
    }));
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data?includeRiders=false") return Promise.resolve({ data: { hubs: [], shops: [], zones: [], riders: [] } });
      if (path.startsWith("/master-data/riders?")) {
        const url = new URL(path, "http://localhost");
        const page = Number(url.searchParams.get("page"));
        const pageSize = Number(url.searchParams.get("pageSize"));
        const search = (url.searchParams.get("search") ?? "").toLowerCase();
        const filtered = allRiders.filter((rider) => [rider.user.name, rider.user.username, rider.user.email, rider.hub?.name].some((value) => value.toLowerCase().includes(search)));
        return Promise.resolve({ data: { items: filtered.slice((page - 1) * pageSize, page * pageSize), pagination: { page, pageSize, total: filtered.length, totalPages: Math.ceil(filtered.length / pageSize) } } });
      }
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });
    renderPage("riders");
    expect(await screen.findByText("Rider 01")).toBeInTheDocument();
    expect(screen.getByText("1–10 of 12 riders")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Zoe Rider")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Search riders" }), { target: { value: "South Hub" } });
    expect(await screen.findByText("Zoe Rider")).toBeInTheDocument();
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith(expect.stringContaining("search=South%20Hub")));
    expect(screen.getByText("1–1 of 1 riders")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(await screen.findByText("Rider 01")).toBeInTheDocument();
    expect(apiMock).toHaveBeenCalledWith("/master-data?includeRiders=false");
  });

  it("lets Superadmin preview a township rule and submits it with rider creation", async () => {
    authRoleMock.role = "SUPERADMIN";
    apiMock.mockImplementation((path: string, options?: { method?: string; body?: string }) => {
      if (path === "/master-data?includeRiders=false") return Promise.resolve({ data: { hubs: [{ id: "hub-1", name: "Main Hub" }], shops: [], zones: [], riders: [] } });
      if (path.startsWith("/master-data/riders?")) return Promise.resolve({ data: { items: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 } } });
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [{ id: "township-a", nameEn: "Township A", nameMy: null, deliveryFee: 4000, district: { nameEn: "District", regionState: { nameEn: "Region" } } }] });
      if (path === "/finance/rider-compensation-rules/preview") return Promise.resolve({ data: { feeBase: 4000, maxCompensation: 4000, finalAmount: 2000, withinFeeLimit: true } });
      if (path === "/master-data/riders" && options?.method === "POST") return Promise.resolve({ data: { id: "new-rider" } });
      return Promise.resolve({ data: [] });
    });
    renderPage("riders");
    fireEvent.click(await screen.findByRole("button", { name: "Add Rider" }));
    const dialog = await screen.findByRole("dialog", { name: "Add Rider" });
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "New Rider" } });
    fireEvent.change(within(dialog).getByLabelText("Username"), { target: { value: "new.rider" } });
    fireEvent.change(within(dialog).getByLabelText("Email address"), { target: { value: "rider@example.com" } });
    fireEvent.change(within(dialog).getByLabelText("Password"), { target: { value: "password123" } });
    fireEvent.change(within(dialog).getByLabelText("Hub"), { target: { value: "hub-1" } });
    const townshipSearch = within(dialog).getByRole("combobox", { name: "Search townships" });
    fireEvent.change(townshipSearch, { target: { value: "Township A" } });
    fireEvent.click(await screen.findByRole("option", { name: /Township A/ }));
    fireEvent.change(within(dialog).getByLabelText(/Percentage rate.*Township A/), { target: { value: "50" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Preview compensation" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/finance/rider-compensation-rules/preview", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining('"percentageRateBps":5000'),
    })));
    expect(await within(dialog).findByText(/2,000 MMK/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Rider" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/master-data/riders", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining('"compensationRules":[{"townshipId":"township-a","method":"PERCENTAGE","percentageRateBps":5000'),
    })));
  });

  it("blocks Add Rider when the server reports compensation exceeds the township fee", async () => {
    authRoleMock.role = "SUPERADMIN";
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data?includeRiders=false") return Promise.resolve({ data: { hubs: [], shops: [], zones: [], riders: [] } });
      if (path.startsWith("/master-data/riders?")) return Promise.resolve({ data: { items: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 } } });
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [{ id: "township-a", nameEn: "Township A", deliveryFee: 1000 }] });
      if (path === "/finance/rider-compensation-rules/preview") return Promise.reject(new Error("Compensation cannot exceed the delivery fee of 1,000 MMK."));
      return Promise.resolve({ data: [] });
    });
    renderPage("riders");
    fireEvent.click(await screen.findByRole("button", { name: "Add Rider" }));
    const dialog = await screen.findByRole("dialog", { name: "Add Rider" });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Search townships" }), { target: { value: "Township A" } });
    fireEvent.click(await screen.findByRole("option", { name: /Township A/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Preview compensation" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Compensation cannot exceed the delivery fee");
    expect(within(dialog).getByRole("button", { name: "Create Rider" })).toBeDisabled();
  });

  it("patches rider pay fields from the edit form", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data?includeRiders=false") {
        return Promise.resolve({
          data: {
            hubs: [{ id: "hub-1", name: "Main Hub" }],
            shops: [],
            zones: [],
            riders: [
              {
                id: "rider-1",
                user: { name: "Ada Rider", email: "ada@example.com" },
                hub: { name: "Main Hub" },
                payModel: "PERCENTAGE",
                commissionRateBps: 4000,
              },
            ],
          },
        });
      }
      if (path.startsWith("/master-data/riders?")) return Promise.resolve({ data: { items: [{ id: "rider-1", user: { name: "Ada Rider", username: "ada", email: "ada@example.com" }, hub: { name: "Main Hub" }, payModel: "PERCENTAGE", commissionRateBps: 4000 }], pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 } } });
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [] });
      if (path === "/master-data/reason-codes") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: { id: "ok" } });
    });
    renderPage("riders");
    await screen.findByText("Ada Rider");
    fireEvent.click(screen.getByRole("button", { name: "Edit Pay — Ada Rider" }));
    fireEvent.change(screen.getByLabelText("Pay model"), { target: { value: "SALARY" } });
    fireEvent.change(screen.getByLabelText("Monthly salary (MMK)"), { target: { value: "250000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save pay" }));
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith("/master-data/riders/rider-1", {
        method: "PATCH",
        body: JSON.stringify({ payModel: "SALARY", commissionRateBps: 0, monthlySalary: 250000 }),
      }),
    );
  });

  it("creates and deactivates configured exception reasons", async () => {
    renderPage("reason-codes");
    await screen.findByText("No answer");
    fireEvent.change(screen.getByLabelText("Reason code"), { target: { value: "customer short" } });
    fireEvent.change(screen.getByLabelText("English label"), { target: { value: "Customer short-paid" } });
    fireEvent.change(screen.getByLabelText("Myanmar label"), { target: { value: "ငွေလျော့ပေး" } });
    fireEvent.click(screen.getByRole("button", { name: "Add reason" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/master-data/reason-codes", { method: "POST", body: JSON.stringify({ code: "CUSTOMER_SHORT", labelEn: "Customer short-paid", labelMy: "ငွေလျော့ပေး", outcome: "PARTIAL", noteRequired: false }) }));
    fireEvent.click(screen.getByRole("button", { name: "Deactivate NO_ANSWER" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/master-data/reason-codes/reason-1", { method: "PATCH", body: JSON.stringify({ active: false }) }));
  });

  it("shows one deep-linkable settings workspace at a time", async () => {
    renderPage("shops");
    expect(await screen.findByRole("heading", { name: "Online shops" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Riders" })).not.toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
  });

  it("opens the existing township compensation manager in the selected rider context", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data?includeRiders=false") return Promise.resolve({ data: { hubs: [], shops: [], zones: [], riders: [] } });
      if (path.startsWith("/master-data/riders?")) return Promise.resolve({ data: { items: [{ id: "rider-1", user: { name: "Ada Rider", username: "ada", email: "ada@example.com" }, payModel: "PERCENTAGE", commissionRateBps: 4000 }], pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 } } });
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });
    renderPage("riders");
    await screen.findByText("Ada Rider");
    expect(screen.getByRole("link", { name: "Compensation rules — Ada Rider" })).toHaveAttribute("href", "/finance/rider-compensation-rules?riderId=rider-1");
  });
});
