import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { datePresetRange } from "@/lib/date-presets";
import { hubBusinessDate } from "@/lib/business-date";
import { manifestStatusList } from "@/lib/manifest-filters";
import { OperationsPage } from "./operations-page";

if (typeof HTMLDialogElement !== "undefined" && !HTMLDialogElement.prototype.showModal) {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement) {
      if (!this.open) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    },
  });
}

const apiMock = vi.hoisted(() => vi.fn());
const apiRawMock = vi.hoisted(() => vi.fn());
const authState = vi.hoisted(() => ({ role: "OPERATIONS_MANAGER" }));

vi.mock("@/lib/api", () => ({ api: apiMock, apiRaw: apiRawMock, ApiError: class ApiError extends Error {} }));
vi.mock("@/app/auth", () => ({
  useAuth: () => ({
    user: { id: "user-1", name: "Ops", email: "ops@example.com", role: authState.role },
  }),
}));

function mockParcelList(data: unknown[], pagination?: { page: number; pageSize: number; total: number; totalPages: number }) {
  apiRawMock.mockImplementation((path: string) => {
    if (path.startsWith("/parcels")) {
      return Promise.resolve({
        json: async () => ({
          data,
          pagination: pagination ?? { page: 1, pageSize: 100, total: data.length, totalPages: 1 },
        }),
      });
    }
    return Promise.resolve({ json: async () => ({ data: [] }), blob: async () => new Blob(), headers: new Headers() });
  });
}

function parcelListResponse(data: unknown[], page = 1, total = data.length, totalPages = 1) {
  return { json: async () => ({ data, pagination: { page, pageSize: 100, total, totalPages } }) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

function renderPage(initialEntry = "/operations/dispatch") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <QueryClientProvider client={queryClient}>
        <OperationsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function renderReturnsPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={["/operations/returns"]}><QueryClientProvider client={queryClient}><OperationsPage workspace="returns" /></QueryClientProvider></MemoryRouter>);
}

describe("OperationsPage", () => {
  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
    authState.role = "OPERATIONS_MANAGER";
    apiMock.mockReset();
    apiRawMock.mockReset();
  });

  it("opens the dedicated returns workspace with the server return queue locked in", async () => {
    mockParcelList([]);
    apiMock.mockResolvedValue({ data: [] });
    renderReturnsPage();
    expect(screen.getByRole("heading", { name: "Return to OS" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Dispatch work queues" })).not.toBeInTheDocument();
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/^\/parcels\?queue=return-to-os/)));
  });

  it("keeps the overdue queue count without rendering the persistent overdue alert banner", async () => {
    mockParcelList([]);
    apiRawMock.mockImplementation((path: string) => path.startsWith("/operations/parcels/overdue-unsent")
      ? Promise.resolve({ json: async () => ({ data: [], pagination: { total: 4 } }) })
      : Promise.resolve({ json: async () => ({ data: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 1 } }) }));
    apiMock.mockResolvedValue({ data: [] });
    renderPage();
    expect(await screen.findByRole("button", { name: "3+ days in hand 4" })).toBeInTheDocument();
    expect(screen.queryByText("Parcels held for 3+ days")).not.toBeInTheDocument();
  });

  it("keeps desktop secondary filters collapsed until requested", async () => {
    mockParcelList([]);
    apiMock.mockResolvedValue({ data: [] });
    renderPage();
    expect(screen.queryByRole("group", { name: "Date range" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "More filters" }));
    expect(screen.getByRole("group", { name: "Date range" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Batch" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Township, 0 selected" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Online shop" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Assignment" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Show delivered and returned/ })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Tracking" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "OS Order ID" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Customer" })).not.toBeInTheDocument();
  });

  it("keeps Dispatch usable when the batch list arrives inside an items object", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => Promise.resolve({
      data: path === "/operations/batches"
        ? { items: [{ id: "batch-1", label: "October", shop: { name: "Shop" } }] }
        : path === "/master-data"
          ? { riders: [], shops: [] }
          : [],
    }));
    renderPage();
    fireEvent.click(screen.getByText("More filters"));
    expect(await screen.findByRole("option", { name: "October · Shop" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Dispatch queue" })).toBeInTheDocument();
  });

  it("keeps the mobile filter dialog open during filter navigation and supports accessible dismissal", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => Promise.resolve({ data: path === "/master-data" ? { shops: [], riders: [] } : [] }));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "More filters" }));
    let dialog = await screen.findByRole("dialog", { name: "More filters" });
    expect((dialog as HTMLDialogElement).open).toBe(true);
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Status" }), { target: { value: "FAILED" } });
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/status=FAILED/)));
    dialog = await screen.findByRole("dialog", { name: "More filters" });
    expect((dialog as HTMLDialogElement).open).toBe(true);

    fireEvent.click(within(dialog).getByRole("button", { name: "Apply filters" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "More filters" })).not.toBeInTheDocument());

    fireEvent.click(await screen.findByRole("button", { name: /More filters/ }));
    dialog = await screen.findByRole("dialog", { name: "More filters" });
    fireEvent(dialog, new Event("cancel", { bubbles: true, cancelable: true }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "More filters" })).not.toBeInTheDocument());

    fireEvent.click(await screen.findByRole("button", { name: /More filters/ }));
    dialog = await screen.findByRole("dialog", { name: "More filters" });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
    fireEvent(window, new Event("resize"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "More filters" })).not.toBeInTheDocument());
  });

  it("preserves active filters while switching queues and clears all filters without leaving the queue", async () => {
    mockParcelList([]);
    apiMock.mockResolvedValue({ data: [] });
    renderPage("/operations/dispatch?shopId=shop-1&status=FAILED");
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringContaining("shopId=shop-1")));
    fireEvent.click(screen.getByRole("button", { name: /With riders/ }));
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringContaining("queue=with-riders")));
    const withRidersPath = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/parcels?")).at(-1)?.[0] as string;
    expect(new URLSearchParams(withRidersPath.split("?")[1]).get("shopId")).toBe("shop-1");
    expect(new URLSearchParams(withRidersPath.split("?")[1]).get("status")).toBe("FAILED");
    expect(new URLSearchParams(withRidersPath.split("?")[1]).get("queue")).toBe("with-riders");
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => {
      const lastPath = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/parcels?")).at(-1)?.[0] as string;
      const params = new URLSearchParams(lastPath.split("?")[1]);
      expect(params.get("queue")).toBe("with-riders");
      expect(params.has("shopId")).toBe(false);
      expect(params.has("status")).toBe(false);
    });
  });

  it("stages advanced filters until Apply and clears only the advanced draft until applied", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => Promise.resolve({
      data: path === "/master-data" ? { shops: [], riders: [] }
        : path === "/master-data/locations/townships" ? [{ id: "hlaing", nameEn: "Hlaing" }, { id: "inseIn", nameEn: "Insein" }]
          : [],
    }));
    renderPage("/operations/dispatch?queue=with-riders&status=FAILED");

    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    fireEvent.click(screen.getByRole("button", { name: "Township, 0 selected" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Hlaing" }));
    expect(screen.getByRole("group", { name: "Active filters" })).not.toHaveTextContent("Hlaing");
    expect(apiRawMock.mock.calls.some(([path]) => String(path).includes("townshipIds=hlaing"))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Clear advanced filters" }));
    expect(screen.getByRole("button", { name: "Township, 0 selected" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Active filters" })).not.toHaveTextContent("Hlaing");
    expect(apiRawMock.mock.calls.some(([path]) => String(path).includes("townshipIds=hlaing"))).toBe(false);
    expect(apiRawMock.mock.calls.some(([path]) => String(path).includes("status=FAILED"))).toBe(true);

    fireEvent.change(await screen.findByRole("searchbox", { name: "Township: Search townships" }), { target: { value: "Insein" } });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Insein" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => {
      const request = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/parcels?")).at(-1)?.[0] as string;
      const params = new URLSearchParams(request.split("?")[1]);
      expect(params.get("townshipIds")).toBe("inseIn");
      expect(params.get("status")).toBe("FAILED");
      expect(params.get("queue")).toBe("with-riders");
    });

    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    fireEvent.click(screen.getByRole("button", { name: "Clear advanced filters" }));
    expect(apiRawMock.mock.calls.some(([path]) => String(path).includes("townshipIds=inseIn"))).toBe(true);
    expect(screen.getByRole("group", { name: "Active filters" })).toHaveTextContent("Township: Insein");
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => {
      const request = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/parcels?")).at(-1)?.[0] as string;
      const params = new URLSearchParams(request.split("?")[1]);
      expect(params.has("township")).toBe(false);
      expect(params.get("status")).toBe("FAILED");
      expect(params.get("queue")).toBe("with-riders");
    });
  });

  it("removes one active filter chip while preserving other URL-backed filters", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => Promise.resolve({ data: path === "/master-data" ? { shops: [], riders: [] } : [] }));
    renderPage("/operations/dispatch?queue=with-riders&shopId=shop-1&status=FAILED");

    expect(await screen.findByRole("group", { name: "Active filters" })).toHaveTextContent("Status: FAILED");
    expect(screen.getByRole("group", { name: "Active filters" })).toHaveTextContent("Online shop: shop-1");
    fireEvent.click(screen.getByRole("button", { name: "Clear Status filter" }));

    await waitFor(() => {
      const request = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/parcels?")).at(-1)?.[0] as string;
      const params = new URLSearchParams(request.split("?")[1]);
      expect(params.has("status")).toBe(false);
      expect(params.get("shopId")).toBe("shop-1");
      expect(params.get("queue")).toBe("with-riders");
    });
    expect(screen.getByRole("group", { name: "Active filters" })).not.toHaveTextContent("Status: FAILED");
    expect(screen.getByRole("group", { name: "Active filters" })).toHaveTextContent("Online shop: shop-1");
  });

  it("groups the date range accessibly and preserves both dates when other filters change", async () => {
    mockParcelList([]);
    apiMock.mockResolvedValue({ data: [] });
    renderPage("/operations/dispatch?from=2026-12-01&to=2026-12-08");

    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    const range = screen.getByRole("group", { name: "Date range" });
    expect(within(range).getByLabelText("From date")).toHaveValue("2026-12-01");
    expect(within(range).getByLabelText("To date")).toHaveValue("2026-12-08");

    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "FAILED" } });
    await waitFor(() => {
      const path = apiRawMock.mock.calls.filter(([url]) => url.startsWith("/parcels?")).at(-1)?.[0] as string;
      const params = new URLSearchParams(path.split("?")[1]);
      expect(params.get("dateFrom")).toBe("2026-12-01");
      expect(params.get("dateTo")).toBe("2026-12-08");
      expect(params.get("status")).toBe("FAILED");
    });

    const originalWidth = window.innerWidth;
    try {
      for (const width of [1600, 1280, 1024, 800, 390]) {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
        fireEvent(window, new Event("resize"));
        if (width < 640) fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
        else if (!screen.getByRole("button", { name: /More filters/ }).getAttribute("aria-expanded")?.includes("true")) fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
        expect(within(screen.getByRole("group", { name: "Date range" })).getByLabelText("From date")).toHaveValue("2026-12-01");
        expect(within(screen.getByRole("group", { name: "Date range" })).getByLabelText("To date")).toHaveValue("2026-12-08");
      }
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
      fireEvent(window, new Event("resize"));
    }
  });

  it("refreshes the parcel board and its supporting overdue, master, and reason data", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => Promise.resolve({ data: path === "/master-data" ? { riders: [], shops: [] } : [] }));
    renderPage();
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringContaining("/operations/parcels/overdue-unsent")));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/master-data"));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/master-data/reason-codes"));
    const overdueBefore = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/operations/parcels/overdue-unsent")).length;
    const mastersBefore = apiMock.mock.calls.filter(([path]) => path === "/master-data").length;
    const reasonsBefore = apiMock.mock.calls.filter(([path]) => path === "/master-data/reason-codes").length;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(apiRawMock.mock.calls.filter(([path]) => path.startsWith("/operations/parcels/overdue-unsent")).length).toBeGreaterThan(overdueBefore));
    await waitFor(() => expect(apiMock.mock.calls.filter(([path]) => path === "/master-data").length).toBeGreaterThan(mastersBefore));
    await waitFor(() => expect(apiMock.mock.calls.filter(([path]) => path === "/master-data/reason-codes").length).toBeGreaterThan(reasonsBefore));
  });

  it("shows a retryable error for an invalid batch-list response", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => Promise.resolve({
      data: path === "/operations/batches" ? { unexpected: true } : path === "/master-data" ? { riders: [], shops: [] } : [],
    }));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t load this data.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Dispatch queue" })).toBeInTheDocument();
  });

  it("keeps Dispatch open when master data contains invalid lists", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => Promise.resolve({
      data: path === "/master-data" ? { riders: {}, shops: {} } : [],
    }));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t load this data.");
    expect(screen.getByRole("heading", { level: 1, name: "Dispatch queue" })).toBeInTheDocument();
    expect(screen.getAllByRole("option", { name: "All" }).length).toBeGreaterThan(0);
  });

  it("does not crash when the return queue has an unexpected response shape", async () => {
    apiRawMock.mockResolvedValue({ json: async () => ({ data: { unexpected: true } }) });
    apiMock.mockImplementation((path: string) => path === "/operations/parcels/paid-to-os/preview"
      ? Promise.resolve({ data: { parcelCount: 0, totalCod: 0, totalFees: 0, sections: [] } })
      : Promise.resolve({ data: { riders: [], shops: [] } }));
    renderReturnsPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t load this data.");
    expect(screen.getByRole("heading", { name: "Return to OS" })).toBeInTheDocument();
  });

  it("accepts a nested return queue item list during an API rollout", async () => {
    apiRawMock.mockResolvedValue({ json: async () => ({ data: { items: [] } }) });
    apiMock.mockImplementation((path: string) => path === "/operations/parcels/paid-to-os/preview"
      ? Promise.resolve({ data: { parcelCount: 0, totalCod: 0, totalFees: 0, sections: [] } })
      : Promise.resolve({ data: { riders: [], shops: [] } }));
    renderReturnsPage();
    expect(await screen.findByText("Nothing here yet")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Return to OS" })).toBeInTheDocument();
  });

  it("keeps Return to OS usable when paid-to-OS preview sections contain a non-array parcel list", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => path === "/operations/parcels/paid-to-os/preview"
      ? Promise.resolve({ data: { parcelCount: 1, totalCod: 1000, totalFees: 0, sections: [{ riderName: "Rider", parcels: { items: [] } }] } })
      : Promise.resolve({ data: { shops: [], riders: [] } }));
    renderReturnsPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t load this data.");
    expect(screen.getByRole("heading", { name: "Return to OS" })).toBeInTheDocument();
  });

  it("uses server queues for rescheduled and overdue parcels without hiding assigned overdue work", async () => {
    mockParcelList([]); apiMock.mockResolvedValue({data:[]}); renderPage();
    fireEvent.click(screen.getByRole("button", {name:"Rescheduled"}));
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/^\/parcels\?queue=rescheduled/)));
    fireEvent.click(screen.getByRole("button", {name:"3+ days in hand"}));
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/^\/parcels\?queue=overdue/)));
    const last = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/parcels?")).at(-1)![0];
    expect(last).not.toContain("assignmentStatus");
    expect(new URLSearchParams(last.split("?")[1]).get("excludeVoided")).toBe("true");
    expect(new URLSearchParams(last.split("?")[1]).get("excludeCompleted")).toBe("true");
  });

  it("includes completed parcels through the checkbox and keeps status filtering consistent", async () => {
    mockParcelList([]); apiMock.mockResolvedValue({ data: [] }); renderPage();
    fireEvent.click(screen.getByRole("button", { name: "More filters" }));
    const checkbox = screen.getByRole("checkbox", { name: "Show delivered and returned parcels" });
    expect(checkbox).not.toBeChecked();
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringContaining("excludeCompleted=true")));
    fireEvent.click(checkbox);
    expect(apiRawMock.mock.calls.some(([path]) => String(path).includes("excludeCompleted=false"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringContaining("excludeCompleted=false")));
    fireEvent.change(screen.getByLabelText("Status", { selector: "select" }), { target: { value: "DELIVERED" } });
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/status=DELIVERED.*excludeCompleted=false/)));
    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Show delivered and returned parcels" }));
    expect(screen.getByLabelText("Status", { selector: "select" })).toHaveValue("DELIVERED");
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(screen.getByLabelText("Status", { selector: "select" })).toHaveValue("");
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringContaining("excludeCompleted=true")));
  });

  it("submits the backend status field with actual COD collected", async () => {
    const parcel = {
      id: "parcel-1",
      trackingNumber: "TRK-1",
      customerName: "Customer",
      address: "Address",
      status: "OUT_FOR_DELIVERY",
      codAmount: 70000,
      deliveryFee: 3000,
      batch: { label: "Batch", pickupDate: "2026-08-11T00:00:00.000Z", shop: { name: "Shop" } },
      rider: { id: "rider-1", user: { name: "Rider" } },
    };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data/reason-codes") {
        return Promise.resolve({
          data: [
            {
              id: "reason-1",
              code: "CUSTOMER_SHORT",
              labelEn: "Customer short-paid",
              labelMy: "ငွေလျော့ပေး",
              outcome: "PARTIAL",
              noteRequired: false,
              active: true,
            },
          ],
        });
      }
      if (path === "/master-data") {
        return Promise.resolve({ data: { shops: [], riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      }
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });

    renderPage();
    await waitFor(() => expect(screen.getByText("TRK-1")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Status TRK-1"), { target: { value: "PARTIAL" } });
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Reason code"), { target: { value: "CUSTOMER_SHORT" } });
    fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "60000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /save/i }));

    await waitFor(() => expect(apiMock).toHaveBeenCalledWith(
      "/parcels/parcel-1/status",
      expect.objectContaining({ method: "POST" }),
    ));
    const statusCall = apiMock.mock.calls.find(([path]) => path === "/parcels/parcel-1/status");
    expect(statusCall).toBeDefined();
    const request = statusCall?.[1] as { method: string; body: string };
    const payload = JSON.parse(request.body);
    expect(payload).toEqual({ status: "PARTIAL", reasonCode: "CUSTOMER_SHORT", actualCodCollected: 60000 });
    expect(payload).not.toHaveProperty("note");
    expect(payload).not.toHaveProperty("walletId");
    expect(payload).not.toHaveProperty("wallet");
    expect(payload).not.toHaveProperty("receiptAmount");
    expect(70000 - payload.actualCodCollected).toBe(10000);
  });

  it("keeps OS reporting out of the Dispatch Queue return filter", async () => {
    const parcel = { id: "return-1", trackingNumber: "TRK-RETURN", customerName: "Customer", address: "Address", status: "PENDING_RETURN", codAmount: 12000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") return Promise.resolve({ data: { shops: [], riders: [] } });
      if (path === "/operations/batches" || path === "/master-data/reason-codes") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });
    renderPage("/operations/dispatch?queue=return-to-os");
    await waitFor(() => expect(screen.getByText("TRK-RETURN")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Generate OS return list" })).not.toBeInTheDocument();
    expect(apiMock.mock.calls.some(([path]) => path === "/finance/os-returns/receive-bulk")).toBe(false);
  });

  it("records a delivered parcel as paid to OS and creates credit without a wallet", async () => {
    const parcel = { id: "parcel-paid", trackingNumber: "TRK-PAID", customerName: "Customer", address: "Address", status: "OUT_FOR_DELIVERY", codAmount: 25000, deliveryFee: 3000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider" } } };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") return Promise.resolve({ data: { shops: [], riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      if (path === "/operations/batches" || path === "/master-data/reason-codes") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });
    renderPage();
    await waitFor(() => expect(screen.getByText("TRK-PAID")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Status TRK-PAID"), { target: { value: "DELIVERED" } });
    fireEvent.click(screen.getByRole("button", { name: /Delivered — paid to OS/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("OS credit after receipt confirmation: 25,000 MMK")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText("Include the full delivery fee in OS credit"));
    expect(within(dialog).getByText("OS credit after receipt confirmation: 28,000 MMK")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm paid to OS" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/parcels/parcel-paid/status", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsIncludeDeliveryFee: true, note: "Ops correction" }),
    })));
  });

  it("keeps a linked paid-to-OS delivery COD-only and leaves the shared fee with the rider", async () => {
    const parcel = { id: "parcel-linked-paid", trackingNumber: "TRK-LINKED-PAID", customerName: "Customer", address: "Address", status: "OUT_FOR_DELIVERY", codAmount: 25000, deliveryFee: 3000, linkGroup: { id: "group-1", totalDeliveryFee: 4000 }, batch: { label: "Batch", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider" } } };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") return Promise.resolve({ data: { shops: [], riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      if (path === "/operations/batches" || path === "/master-data/reason-codes") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });
    renderPage();
    await screen.findByText("TRK-LINKED-PAID");
    fireEvent.change(screen.getByLabelText("Status TRK-LINKED-PAID"), { target: { value: "DELIVERED" } });
    fireEvent.click(screen.getByRole("button", { name: /Delivered — paid to OS/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Include the full delivery fee in OS credit")).toBeDisabled();
    expect(within(dialog).getByText(/Paid to OS applies to this parcel's COD only/)).toBeInTheDocument();
    expect(within(dialog).getByText("OS credit after receipt confirmation: 25,000 MMK")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm paid to OS" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/parcels/parcel-linked-paid/status", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsIncludeDeliveryFee: false, note: "Ops correction" }),
    })));
  });

  it("shows an operations-manager delivery error inside the open modal and allows closing it", async () => {
    const parcel = { id: "parcel-error", trackingNumber: "TRK-ERROR", customerName: "Customer", address: "Address", status: "OUT_FOR_DELIVERY", codAmount: 25000, deliveryFee: 3000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider" } } };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") return Promise.resolve({ data: { shops: [], riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      if (path === "/operations/batches" || path === "/master-data/reason-codes") return Promise.resolve({ data: [] });
      if (path === "/parcels/parcel-error/status") return Promise.reject(new Error("Cashbook day is already closed"));
      return Promise.resolve({ data: {} });
    });
    renderPage();
    await screen.findByText("TRK-ERROR");
    fireEvent.change(screen.getByLabelText("Status TRK-ERROR"), { target: { value: "DELIVERED" } });
    const dialog = screen.getByRole("dialog", { name: "Record delivery" });
    fireEvent.click(within(dialog).getByRole("button", { name: /Rider collected from customer/ }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Cashbook day is already closed");
    expect(within(dialog).getByRole("button", { name: /Rider collected from customer/ })).toBeEnabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Record delivery" })).not.toBeInTheDocument();
  });

  it("sends an ops correction note when changing status without an exception dialog", async () => {
    const parcel = {
      id: "parcel-1",
      trackingNumber: "TRK-1",
      customerName: "Customer",
      address: "Address",
      status: "ASSIGNED",
      codAmount: 25000,
      batch: { label: "Batch", pickupDate: "2026-08-11T00:00:00.000Z", shop: { name: "Shop" } },
      rider: { id: "rider-1", user: { name: "Rider" } },
    };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") {
        return Promise.resolve({ data: { riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      }
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });

    renderPage();
    await screen.findByText("TRK-1");
    fireEvent.change(screen.getByLabelText("Status TRK-1"), { target: { value: "OUT_FOR_DELIVERY" } });

    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith(
        "/parcels/parcel-1/status",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ status: "OUT_FOR_DELIVERY", note: "Ops correction" }),
        }),
      ),
    );
  });

  it("blocks failed status save when the reason requires a note", async () => {
    const parcel = {
      id: "parcel-1",
      trackingNumber: "TRK-1",
      customerName: "Customer",
      address: "Address",
      status: "OUT_FOR_DELIVERY",
      codAmount: 25000,
      batch: { label: "Batch", pickupDate: "2026-08-11T00:00:00.000Z", shop: { name: "Shop" } },
      rider: { id: "rider-1", user: { name: "Rider" } },
    };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data/reason-codes") {
        return Promise.resolve({
          data: [
            {
              id: "reason-1",
              code: "NO_ANSWER",
              labelEn: "No answer",
              labelMy: "မကိုင်",
              outcome: "FAILED",
              noteRequired: true,
              active: true,
            },
          ],
        });
      }
      if (path === "/master-data") {
        return Promise.resolve({ data: { riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      }
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      if (path === "/parcels/parcel-1") return Promise.resolve({ data: { status: "FAILED", statusHistory: [{ toStatus: "FAILED", reasonCode: "NO_ANSWER", note: "Called twice" }] } });
      return Promise.resolve({ data: {} });
    });

    renderPage();
    await screen.findByText("TRK-1");
    fireEvent.change(screen.getByLabelText("Status TRK-1"), { target: { value: "FAILED" } });
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Reason code"), { target: { value: "NO_ANSWER" } });
    expect(within(dialog).getByRole("button", { name: /save/i })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Reason note"), { target: { value: "Called twice" } });
    expect(within(dialog).getByRole("button", { name: /save/i })).toBeEnabled();
    fireEvent.click(within(dialog).getByRole("button", { name: /save/i }));

    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith(
        "/parcels/parcel-1/status",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            status: "FAILED",
            reasonCode: "NO_ANSWER",
            note: "Called twice",
          }),
        }),
      ),
    );
    const decision = await screen.findByRole("dialog", { name: "What should happen next?" });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(within(decision).getByRole("button", { name: "Confirm next step" })).toBeDisabled();
    fireEvent.click(within(decision).getByRole("radio", { name: "Return to OS" }));
    fireEvent.change(within(decision).getByLabelText("Next-step reason"), { target: { value: "Customer asked us to return it" } });
    fireEvent.click(within(decision).getByRole("button", { name: "Confirm next step" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/operations/parcels/parcel-1/failed-decision", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "RETURN_TO_OS", reason: "Customer asked us to return it" }) })));
  });

  it("opens a rider failure from the alert link directly at its decision step", async () => {
    mockParcelList([{ id: "parcel-1", trackingNumber: "TRK-1", customerName: "Customer", address: "Address", status: "FAILED", reasonCode: "CUSTOMER_UNAVAILABLE", codAmount: 25000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider" } } }]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") return Promise.resolve({ data: { riders: [] } });
      if (path === "/parcels/parcel-1") return Promise.resolve({ data: { status: "FAILED", statusHistory: [{ toStatus: "FAILED", reasonCode: "CUSTOMER_UNAVAILABLE", note: "Customer asked for Friday" }] } });
      return Promise.resolve({ data: [] });
    });
    renderPage("/operations/dispatch?trackingNumber=TRK-1&decision=parcel-1");
    const decision = await screen.findByRole("dialog", { name: "What should happen next?" });
    expect(await within(decision).findByText("Customer asked for Friday")).toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalledWith("/parcels/parcel-1/status", expect.anything());
    fireEvent.click(within(decision).getByRole("radio", { name: "Reschedule date" }));
    fireEvent.change(within(decision).getByLabelText("Reschedule date", { selector: "input[type=date]" }), { target: { value: "2099-01-05" } });
    fireEvent.change(within(decision).getByLabelText("Next-step reason"), { target: { value: "Customer requested Friday" } });
    fireEvent.click(within(decision).getByRole("button", { name: "Confirm next step" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/operations/parcels/parcel-1/failed-decision", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "RESCHEDULE", plannedDeliveryDate: "2099-01-05", reason: "Customer requested Friday" }) })));
  });

  it("waits for the newly filtered parcel before consuming a same-page decision link", async () => {
    const oldParcel = { id: "old", trackingNumber: "TRK-OLD", customerName: "Old", address: "Address", status: "ASSIGNED", codAmount: 1000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null };
    const failedParcel = { ...oldParcel, id: "failed", trackingNumber: "TRK-FAILED", status: "FAILED" };
    apiRawMock.mockImplementation((path: string) => Promise.resolve({ json: async () => ({ data: [path.includes("TRK-FAILED") ? failedParcel : oldParcel], pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 } }) }));
    apiMock.mockImplementation((path: string) => path === "/master-data" ? Promise.resolve({ data: { riders: [] } }) : path === "/parcels/failed" ? Promise.resolve({ data: { status: "FAILED", statusHistory: [{ toStatus: "FAILED", note: "No answer" }] } }) : Promise.resolve({ data: [] }));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter initialEntries={["/operations/dispatch?trackingNumber=TRK-OLD"]}><QueryClientProvider client={queryClient}><Link to="/operations/dispatch?trackingNumber=TRK-FAILED&decision=failed">Open alert</Link><OperationsPage /></QueryClientProvider></MemoryRouter>);
    await screen.findByText("TRK-OLD");
    fireEvent.click(screen.getByRole("link", { name: "Open alert" }));
    expect(await screen.findByRole("dialog", { name: "What should happen next?" })).toHaveTextContent("TRK-FAILED");
  });

  it("does not allow a failed decision without loading the rider's failure details", async () => {
    mockParcelList([{ id: "failed", trackingNumber: "TRK-FAILED", customerName: "Customer", address: "Address", status: "FAILED", codAmount: 1000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null }]);
    apiMock.mockImplementation((path: string) => path === "/master-data" ? Promise.resolve({ data: { riders: [] } }) : path === "/parcels/failed" ? Promise.reject(new Error("Offline")) : Promise.resolve({ data: [] }));
    renderPage("/operations/dispatch?trackingNumber=TRK-FAILED&decision=failed");
    const dialog = await screen.findByRole("dialog", { name: "What should happen next?" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Could not load the rider's failure details");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Try again tomorrow" }));
    fireEvent.change(within(dialog).getByLabelText("Next-step reason"), { target: { value: "Retry requested" } });
    expect(within(dialog).getByRole("button", { name: "Confirm next step" })).toBeDisabled();
    expect(apiMock).not.toHaveBeenCalledWith("/operations/parcels/failed/failed-decision", expect.anything());
  });

  it("opens the edit parcel modal for assigned parcels", async () => {
    mockParcelList([
      {
        id: "assigned",
        trackingNumber: "TRK-ASSIGNED",
        orderId: "99",
        customerName: "Customer",
        customerPhone: "09111",
        address: "Address line",
        status: "ASSIGNED",
        codAmount: 25000,
        townshipId: "tw-1",
        zoneId: null,
        township: "Ahlone",
        batch: { label: "Batch", pickupDate: "2026-08-11T00:00:00.000Z", shop: { name: "Shop" } },
        rider: { id: "rider-1", user: { name: "Rider" } },
      },
    ]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") {
        return Promise.resolve({ data: { riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      }
      if (path === "/master-data/locations/townships") {
        return Promise.resolve({
          data: [{ id: "tw-1", nameEn: "Ahlone", district: { nameEn: "West", regionState: { nameEn: "Yangon" } } }],
        });
      }
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });

    renderPage();
    await screen.findByText("TRK-ASSIGNED");
    fireEvent.click(screen.getByRole("button", { name: /edit parcel TRK-ASSIGNED/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Edit parcel")).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue("Customer")).toBeInTheDocument();
  });

  it("lazy-loads attributable parcel field history",async()=>{
    mockParcelList([{id:"audit-1",trackingNumber:"TRK-AUDIT",customerName:"Customer",address:"Address",status:"DELIVERED",codAmount:25000,deliveryFee:3000,batch:{label:"Batch",pickupDate:"2026-08-11T00:00:00.000Z",shop:{name:"Shop"}},rider:{id:"rider-1",user:{name:"Rider"}}}]);
    apiMock.mockImplementation((path:string)=>{
      if(path==="/parcels/audit-1/field-history")return Promise.resolve({data:[{id:"audit-row-1",createdAt:"2026-08-12T10:00:00.000Z",before:{customerName:"Old customer",deliveryFee:2500},after:{customerName:"New customer",deliveryFee:3000},actor:{id:"ops-1",name:"Ops Manager",role:"OPERATIONS_MANAGER"}}]});
      if(path==="/master-data")return Promise.resolve({data:{riders:[]}});
      return Promise.resolve({data:[]});
    });
    renderPage();await screen.findByText("TRK-AUDIT");
    expect(apiMock).not.toHaveBeenCalledWith("/parcels/audit-1/field-history");
    fireEvent.click(screen.getByRole("button",{name:"Field history TRK-AUDIT"}));
    const dialog=await screen.findByRole("dialog",{name:"Parcel field history"});
    expect(await within(dialog).findByText("Ops Manager")).toBeInTheDocument();
    expect(within(dialog).getByText("Old customer")).toBeInTheDocument();
    expect(within(dialog).getByText("New customer")).toBeInTheDocument();
    expect(apiMock).toHaveBeenCalledWith("/parcels/audit-1/field-history");
  });

  it("opens delivered parcels for contact corrections while locking delivery fields", async () => {
    mockParcelList([{
      id: "delivered", trackingNumber: "TRK-DELIVERED", customerName: "Customer", address: "Address",
      status: "DELIVERED", codAmount: 52000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null,
    }]);
    apiMock.mockImplementation((path: string) => path === "/master-data"
      ? Promise.resolve({ data: { riders: [] } })
      : Promise.resolve({ data: [] }));

    renderPage();
    await screen.findByText("TRK-DELIVERED");
    const edit = screen.getByRole("button", { name: /edit parcel TRK-DELIVERED/i });
    expect(edit).toBeEnabled();
    fireEvent.click(edit);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("note")).toHaveTextContent("customer contact details");
    expect(within(dialog).getByLabelText("Customer")).toBeEnabled();
    expect(within(dialog).getByLabelText("COD")).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: /save/i })).toBeEnabled();
  });

  it("populates the batch filter dropdown from operations batches", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/operations/batches") {
        return Promise.resolve({
          data: [
            {
              id: "batch-1",
              label: "SNMD 11.08.2026",
              pickupDate: "2026-08-11T00:00:00.000Z",
              shop: { name: "SNMD" },
              parcels: [],
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "More filters" }));
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "SNMD 11.08.2026 · SNMD" })).toBeInTheDocument();
    });
  });

  it("applies a dashboard status deep link to the visible filter and parcel request", async () => {
    mockParcelList([]);
    apiMock.mockResolvedValue({ data: [] });
    renderPage("/operations/dispatch?status=PENDING_RETURN");
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("PENDING_RETURN");
    await waitFor(() =>
      expect(apiRawMock).toHaveBeenCalledWith(expect.stringContaining("status=PENDING_RETURN")),
    );
  });

  it("keeps status select available for non-delivery parcels", async () => {
    mockParcelList([
      {
        id: "assigned",
        trackingNumber: "TRK-ASSIGNED",
        customerName: "Customer",
        status: "ASSIGNED",
        codAmount: 25000,
        batch: { label: "Batch", shop: { name: "Shop" } },
        rider: { id: "rider-1", user: { name: "Rider" } },
      },
    ]);
    apiMock.mockImplementation((path: string) =>
      path === "/master-data"
        ? Promise.resolve({ data: { riders: [{ id: "rider-1", user: { name: "Rider" } }] } })
        : Promise.resolve({ data: [] }),
    );
    renderPage();
    await screen.findByText("TRK-ASSIGNED");
    expect(screen.getByLabelText("Status TRK-ASSIGNED")).toHaveValue("ASSIGNED");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("requires a free-text reason in the Pending Return status modal and posts that reason", async () => {
    mockParcelList([{id:"parcel-return",trackingNumber:"TRK-RETURN",customerName:"Customer",address:"Address",status:"FAILED",codAmount:12000,batch:{label:"Batch",shop:{name:"Shop"}},rider:null}]);
    apiMock.mockImplementation((path:string)=>path==="/master-data"?Promise.resolve({data:{riders:[]}}):path==="/parcels/parcel-return/status"?Promise.resolve({data:{}}):Promise.resolve({data:[]}));
    renderPage();
    await screen.findByText("TRK-RETURN");
    fireEvent.change(screen.getByLabelText("Status TRK-RETURN"),{target:{value:"PENDING_RETURN"}});
    const dialog=await screen.findByRole("dialog");
    const save=within(dialog).getByRole("button",{name:"Save"});
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Return reason"),{target:{value:"No"}});
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Return reason"),{target:{value:"Customer requested another delivery date"}});
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith("/operations/parcels/parcel-return/failed-decision",expect.objectContaining({method:"POST",body:expect.stringContaining('"reason":"Customer requested another delivery date"')})));
  });

  it("allows selecting an unassigned exception parcel for multi-edit", async () => {
    mockParcelList([
      {
        id: "parcel-failed",
        trackingNumber: "TRK-FAILED",
        customerName: "Customer",
        address: "Address",
        status: "FAILED",
        codAmount: 25000,
        batch: { label: "Batch", shop: { name: "Shop" } },
        rider: null,
      },
    ]);
    apiMock.mockResolvedValue({ data: [] });

    renderPage();

    await waitFor(() => expect(screen.getByText("TRK-FAILED")).toBeInTheDocument());
    const checkbox = screen.getByRole("checkbox", { name: /select TRK-FAILED/i });
    expect(checkbox).toBeEnabled();
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.getByText("selected parcels")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(checkbox).not.toBeChecked();
  });

  it("updates selected parcel statuses in one atomic bulk request", async () => {
    mockParcelList([
      { id: "parcel-1", trackingNumber: "TRK-1", customerName: "One", address: "A", status: "ASSIGNED", codAmount: 1000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider" } } },
      { id: "parcel-2", trackingNumber: "TRK-2", customerName: "Two", address: "B", status: "PICKED_UP", codAmount: 2000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null },
    ]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") return Promise.resolve({ data: { riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      if (path === "/operations/batches" || path === "/master-data/reason-codes") return Promise.resolve({ data: [] });
      if (path === "/parcels/bulk-status") return Promise.resolve({ data: { updatedCount: 2, parcels: [] } });
      return Promise.resolve({ data: [] });
    });
    renderPage();
    await screen.findByText("TRK-1");
    fireEvent.click(screen.getByRole("checkbox", { name: /select TRK-1/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: /select TRK-2/i }));
    fireEvent.change(screen.getByLabelText("Apply status"), { target: { value: "OUT_FOR_DELIVERY" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply status" }));

    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/parcels/bulk-status", {
      method: "POST",
      body: JSON.stringify({ parcelIds: ["parcel-1", "parcel-2"], status: "OUT_FOR_DELIVERY", note: "Ops correction" }),
    }));
    expect(apiMock.mock.calls.filter(([path]) => /^\/parcels\/[^/]+\/status$/.test(path))).toHaveLength(0);
  });

  it("requires a collection mode before bulk-changing parcels to delivered", async () => {
    mockParcelList([
      { id: "parcel-1", trackingNumber: "TRK-1", customerName: "One", address: "A", status: "OUT_FOR_DELIVERY", codAmount: 1000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider" } } },
    ]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") return Promise.resolve({ data: { riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      if (path === "/operations/batches" || path === "/master-data/reason-codes") return Promise.resolve({ data: [] });
      if (path === "/parcels/bulk-status") return Promise.resolve({ data: { updatedCount: 1, parcels: [] } });
      return Promise.resolve({ data: [] });
    });
    renderPage();
    await screen.findByText("TRK-1");
    fireEvent.click(screen.getByRole("checkbox", { name: /select TRK-1/i }));
    fireEvent.change(screen.getByLabelText("Apply status"), { target: { value: "DELIVERED" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply status" }));

    expect(apiMock.mock.calls.some(([path]) => path === "/parcels/bulk-status")).toBe(false);
    const dialog = screen.getByRole("dialog", { name: "Record delivery" });
    fireEvent.click(within(dialog).getByRole("button", { name: /Rider collected from customer/ }));

    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/parcels/bulk-status", {
      method: "POST",
      body: JSON.stringify({ parcelIds: ["parcel-1"], status: "DELIVERED", note: "Ops correction", collectionMode: "CASH_RECEIPT_EXCEPTION" }),
    }));
  });

  it("offers a COD-only paid-to-OS correction for an already-delivered linked parcel", async () => {
    const parcel = { id: "parcel-linked-correction", trackingNumber: "TRK-LINKED-CORRECTION", customerName: "Customer", address: "Address", status: "DELIVERED", collectionMode: "CASH_RECEIPT_EXCEPTION", codAmount: 25000, deliveryFee: 3000, linkGroup: { id: "group-1", totalDeliveryFee: 4000 }, batch: { label: "Batch", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider" } } };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") return Promise.resolve({ data: { shops: [], riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      if (path === "/operations/batches" || path === "/master-data/reason-codes") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: {} });
    });
    renderPage();
    await screen.findByText("TRK-LINKED-CORRECTION");
    fireEvent.click(screen.getByRole("button", { name: "Delivered — paid to OS TRK-LINKED-CORRECTION" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Include the full delivery fee in OS credit")).toBeDisabled();
    expect(within(dialog).getByText("OS credit after receipt confirmation: 25,000 MMK")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm paid to OS" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/parcels/parcel-linked-correction/status", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsIncludeDeliveryFee: false, note: "Ops correction" }),
    })));
  });

  it("reassigns an eligible parcel via inline rider select", async () => {
    const parcel = {
      id: "parcel-1",
      trackingNumber: "TRK-1",
      customerName: "Customer",
      address: "Address",
      status: "ASSIGNED",
      codAmount: 25000,
      batch: { label: "Batch", shop: { name: "Shop" } },
      rider: { id: "rider-1", user: { name: "Current Rider" } },
    };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") {
        return Promise.resolve({
          data: {
            riders: [
              { id: "rider-1", user: { name: "Current Rider" } },
              { id: "rider-2", user: { name: "New Rider" } },
            ],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
    renderPage();

    await waitFor(() => expect(screen.getByText("TRK-1")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Rider TRK-1"), { target: { value: "rider-2" } });

    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith("/operations/parcels/parcel-1/reassign", {
        method: "POST",
        body: JSON.stringify({ riderId: "rider-2", reason: "Ops inline reassignment" }),
      }),
    );
  });

  it("shows correct rider action for delivered parcels", async () => {
    mockParcelList([
      {
        id: "parcel-delivered",
        trackingNumber: "TRK-DLV",
        customerName: "Customer",
        address: "Address",
        status: "DELIVERED",
        codAmount: 25000,
        batch: { label: "Batch", shop: { name: "Shop" } },
        rider: { id: "rider-1", user: { name: "Wrong Rider" } },
      },
    ]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") {
        return Promise.resolve({
          data: {
            riders: [
              { id: "rider-1", user: { name: "Wrong Rider" } },
              { id: "rider-2", user: { name: "Correct Rider" } },
            ],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
    renderPage();
    await waitFor(() => expect(screen.getByText("TRK-DLV")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Correct rider TRK-DLV/i })).toBeInTheDocument();
  });

  it("uses the dashboard batch link as a parcel query filter", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/operations/batches") {
        return Promise.resolve({
          data: [
            {
              id: "batch-7",
              label: "Batch 7",
              pickupDate: "2026-08-11T00:00:00.000Z",
              shop: { name: "Shop" },
              parcels: [],
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
    renderPage("/operations/dispatch?batchId=batch-7");
    await waitFor(() =>
      expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/^\/parcels\?.*batchId=batch-7/)),
    );
    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    await waitFor(() => expect(screen.getByLabelText("Batch")).toHaveValue("batch-7"));
  });

  it("requests parcel pages with pageSize 100", async () => {
    mockParcelList([]);
    apiMock.mockResolvedValue({ data: [] });
    renderPage();
    await waitFor(() =>
      expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/^\/parcels\?.*pageSize=100(?:&|$)/)),
    );
  });

  it("hides assign and multi-edit controls for non-dispatch roles", async () => {
    authState.role = "FINANCE";
    mockParcelList([
      {
        id: "parcel-1",
        trackingNumber: "TRK-1",
        customerName: "Customer",
        address: "Address",
        status: "CREATED",
        codAmount: 25000,
        batch: { label: "Batch", shop: { name: "Shop" } },
        rider: null,
      },
    ]);
    apiMock.mockResolvedValue({ data: [] });
    renderPage();

    await screen.findByText("TRK-1");
    expect(screen.queryByRole("button", { name: /Assign & dispatch/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Assign to rider")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: /select TRK-1/i }));
    expect(screen.queryByText(/multi-edit/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Rider TRK-1")).toBeDisabled();
    expect(screen.getByLabelText("Status TRK-1")).toBeDisabled();
  });

  it("shows a date-change alert when a parcel failed with a reschedule reason", async () => {
    mockParcelList([
      {
        id: "parcel-reschedule",
        trackingNumber: "TRK-RESCHED",
        orderId: "OS-900",
        customerName: "Customer",
        address: "Address",
        status: "FAILED",
        reasonCode: "RESCHEDULE",
        codAmount: 25000,
        deliveryFee: 3000,
        batch: { label: "Batch", pickupDate: "2026-08-11T00:00:00.000Z", shop: { name: "Shop" } },
        rider: { id: "rider-1", user: { name: "Rider" } },
      },
    ]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") {
        return Promise.resolve({ data: { shops: [], riders: [{ id: "rider-1", user: { name: "Rider" } }] } });
      }
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });

    renderPage();
    expect(await screen.findByText("Customer requested another delivery day")).toBeInTheDocument();
    expect(screen.getByText("TRK-RESCHED")).toBeInTheDocument();
    expect(screen.getByText("OS-900")).toBeInTheDocument();
  });

  it("previews the dispatch manifest for all hub riders when none are selected", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") {
        return Promise.resolve({ data: { riders: [{ id: "rider-1", user: { name: "Aung Aung" } }] } });
      }
      if (path === "/operations/parcels/manifest/preview") {
        return Promise.resolve({
          data: {
            riderCount: 0,
            parcelCount: 0,
            summary: { parcelCount: 0, delivered: 0, partial: 0, failed: 0, rejected: 0, pendingReturn: 0, toDeliver: 0, totalCod: 0, totalFees: 0 },
            sections: [],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Download manifest" }));
    const dialog = await screen.findByRole("dialog", { name: "Download manifest" });
    expect(dialog).toBeInTheDocument();
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    await waitFor(() => {
      const call = apiMock.mock.calls.find(([path]) => path === "/operations/parcels/manifest/preview");
      expect(call?.[1]).toEqual(expect.objectContaining({ method: "POST" }));
      const body = JSON.parse(String(call?.[1]?.body ?? "{}")) as {
        riderIds?: string[];
        statuses?: string[];
        dateFrom?: string;
        dateTo?: string;
      };
      expect(body.riderIds).toBeUndefined();
      expect(body.statuses).toEqual(manifestStatusList("toDeliver"));
      expect(body).toMatchObject(datePresetRange("today"));
    });
  });

  it("shows Paid to OS deliveries beside physical returns and downloads one combined PDF", async () => {
    mockParcelList([{ id: "return-1", trackingNumber: "TRK-RETURN", customerName: "Return Customer", status: "PENDING_RETURN", codAmount: 12000, batch: { label: "Batch", shop: { name: "Shop One" } } }]);
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data") {
        return Promise.resolve({
          data: {
            shops: [{ id: "shop-1", name: "Shop One" }],
            riders: [{ id: "rider-1", user: { name: "Aung Aung" } }],
          },
        });
      }
      if (path === "/operations/parcels/paid-to-os/preview") {
        return Promise.resolve({
          data: {
            parcelCount: 1,
            totalCod: 50000,
            totalFees: 3000,
            sections: [
              {
                riderName: "Aung Aung",
                parcels: [
                  {
                    id: "parcel-paid",
                    trackingNumber: "TRK-PAID",
                    customerName: "Customer",
                    shopName: "Shop One",
                    codAmount: 50000,
                    deliveryFee: 3000,
                    paidToOsFeeIncluded: true,
                    handoverStatus: "PENDING",
                  },
                ],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
    renderReturnsPage();
    await waitFor(() => {
      const call = apiMock.mock.calls.find(([path]) => path === "/operations/parcels/paid-to-os/preview");
      expect(call?.[1]).toEqual(expect.objectContaining({ method: "POST" }));
      const body = JSON.parse(String(call?.[1]?.body ?? "{}")) as {
        dateFrom?: string;
        dateTo?: string;
        shopId?: string;
        riderId?: string;
      };
      expect(body).toEqual({
        dateFrom: hubBusinessDate(),
        dateTo: hubBusinessDate(),
      });
      expect(body.shopId).toBeUndefined();
      expect(body.riderId).toBeUndefined();
    });
    expect(await screen.findByText("TRK-PAID")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View parcel details TRK-PAID" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View parcel details TRK-RETURN" })).toBeInTheDocument();
    expect(screen.getByText("1 parcels · COD 50,000 MMK · fees 3,000 MMK")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "OS handover parcels" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Type" })).toBeInTheDocument();
    expect(screen.getAllByText("Physical returns")).toHaveLength(1);
    expect(screen.getAllByText("Paid to OS deliveries")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Confirm received by OS" }));
    const receiptDialog = screen.getByRole("dialog", { name: "Confirm received by OS" });
    expect(within(receiptDialog).getByText(/53,000 MMK/)).toBeInTheDocument();
    fireEvent.click(within(receiptDialog).getByRole("button", { name: "Confirm received by OS" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith(
      "/operations/parcels/parcel-paid/paid-to-os/confirm",
      expect.objectContaining({ method: "POST", body: expect.any(String) }),
    ));
    expect(screen.getByRole("button", { name: "Download combined OS handover PDF" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Download Paid to OS PDF" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("TRK-RETURN"));
    fireEvent.click(screen.getByRole("button", { name: "Download combined OS handover PDF" }));
    await waitFor(() => {
      const call = apiRawMock.mock.calls.find(([path]) => path === "/operations/parcels/os-handover/pdf");
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        parcelIds: ["return-1"],
        dateFrom: hubBusinessDate(),
        dateTo: hubBusinessDate(),
      });
    });
  });

  it("does not show a standalone Paid to OS handover button on dispatch", async () => {
    mockParcelList([]);
    apiMock.mockResolvedValue({ data: [] });
    renderPage();
    expect(await screen.findByRole("button", { name: "To assign" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Paid to OS handover" })).not.toBeInTheDocument();
  });

  it("keeps dispatch controls off the focused Return to OS workspace", async () => {
    mockParcelList([]);
    apiMock.mockResolvedValue({ data: [] });
    renderReturnsPage();
    expect(await screen.findByRole("heading", { name: "Return to OS" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Dispatch queue" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Assign & dispatch (0)" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "OS handover parcels" })).toBeInTheDocument();
  });

  it("requests server sorting across pages and resets to page one when the sort changes", async () => {
    const parcel = { id: "sort-1", trackingNumber: "LTY-10000", orderId: "OS-1", customerName: "Customer", status: "CREATED", codAmount: 1000, deliveryFee: 100, batch: { id: "batch-1", label: "Batch", shop: { name: "Shop" } }, rider: null };
    mockParcelList([parcel], { page: 1, pageSize: 100, total: 201, totalPages: 3 });
    apiMock.mockImplementation((path: string) => Promise.resolve({ data: path === "/master-data" ? { shops: [], riders: [] } : [] }));
    renderPage();
    await screen.findByText("OS-1");
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "OS Order ID" }));
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/sortBy=orderId&sortDirection=asc/)));
    let table = await screen.findByRole("table");
    expect(within(table).getByRole("columnheader", { name: /OS Order ID/ })).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/sortBy=orderId&sortDirection=asc&page=2/)));
    table = await screen.findByRole("table");
    fireEvent.click(within(table).getByRole("button", { name: "OS Order ID" }));
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/sortBy=orderId&sortDirection=desc&page=1/)));
    table = await screen.findByRole("table");
    expect(within(table).getByRole("columnheader", { name: /OS Order ID/ })).toHaveAttribute("aria-sort", "descending");
  });

  it("uses one debounced URL-backed parcel search and keeps shop filters combined", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => Promise.resolve({ data: path === "/master-data" ? { shops: [], riders: [] } : [] }));
    renderPage("/operations/dispatch?shopId=shop-1");
    const search = screen.getByRole("textbox", { name: "Search parcels" });
    fireEvent.change(search, { target: { value: "  Mg Mg  " } });
    expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/q=Mg\+Mg.*shopId=shop-1/)), { timeout: 3000 });
    const lastParcelRequest = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/parcels?")).at(-1)?.[0] as string;
    expect(lastParcelRequest).toContain("q=Mg+Mg");
    expect(lastParcelRequest).toContain("shopId=shop-1");
    expect(lastParcelRequest).not.toContain("trackingNumber=");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/shopId=shop-1/)));
  });

  it("clears a stale selection during rapid searches and ignores late responses", async () => {
    const parcelA = { id: "parcel-a", trackingNumber: "LTY-A", orderId: "OS-A", customerName: "A", status: "CREATED", codAmount: 1000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null };
    const parcelB = { id: "parcel-b", trackingNumber: "LTY-B", orderId: "OS-B", customerName: "B", status: "CREATED", codAmount: 2000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null };
    const parcelC = { id: "parcel-c", trackingNumber: "LTY-C", orderId: "OS-C", customerName: "C", status: "CREATED", codAmount: 3000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null };
    const staleRefresh = deferred<ReturnType<typeof parcelListResponse>>();
    const searchB = deferred<ReturnType<typeof parcelListResponse>>();
    const searchC = deferred<ReturnType<typeof parcelListResponse>>();
    let parcelARequests = 0;
    apiRawMock.mockImplementation((path: string) => {
      if (path.startsWith("/parcels?")) {
        const params = new URLSearchParams(path.split("?")[1]);
        const query = params.get("q");
        if (query === "parcel a") return ++parcelARequests === 1 ? Promise.resolve(parcelListResponse([parcelA])) : staleRefresh.promise;
        if (query === "parcel b") return searchB.promise;
        if (query === "parcel c") return searchC.promise;
        return Promise.resolve(parcelListResponse([]));
      }
      return Promise.resolve({ json: async () => ({ data: [] }), blob: async () => new Blob(), headers: new Headers() });
    });
    apiMock.mockImplementation((path: string) => Promise.resolve({ data: path === "/master-data" ? { shops: [], riders: [] } : [] }));

    renderPage("/operations/dispatch?q=parcel%20a");
    await screen.findByText("LTY-A");
    fireEvent.click(screen.getByRole("checkbox", { name: /select LTY-A/i }));
    const bulkAction = screen.getByRole("button", { name: "Reschedule selected parcels" });
    expect(bulkAction).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(parcelARequests).toBe(2));
    expect(screen.getByRole("button", { name: "Reschedule selected parcels" })).toBeDisabled();

    const search = screen.getByRole("textbox", { name: "Search parcels" });
    fireEvent.change(search, { target: { value: "parcel b" } });
    expect(screen.queryByText("selected parcels")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reschedule selected parcels" })).not.toBeInTheDocument();
    await waitFor(() => expect(apiRawMock.mock.calls.some(([path]) => String(path).includes("q=parcel+b"))).toBe(true));

    fireEvent.change(search, { target: { value: "parcel c" } });
    expect(screen.queryByText("selected parcels")).not.toBeInTheDocument();
    await waitFor(() => expect(apiRawMock.mock.calls.some(([path]) => String(path).includes("q=parcel+c"))).toBe(true));

    staleRefresh.resolve(parcelListResponse([parcelA]));
    searchB.resolve(parcelListResponse([parcelB]));
    await waitFor(() => expect(screen.queryByText("LTY-B")).not.toBeInTheDocument());
    expect(screen.queryByText("selected parcels")).not.toBeInTheDocument();

    searchC.resolve(parcelListResponse([parcelC]));
    await screen.findByText("LTY-C");
    expect(screen.queryByText("selected parcels")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /select LTY-C/i }));
    expect(screen.getByText("selected parcels")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reschedule selected parcels" })).toBeEnabled();
  });

  it("clears selection when server-scoped results change after a refresh", async () => {
    const parcelA = { id: "hub-a", trackingNumber: "LTY-HUB-A", orderId: "OS-A", customerName: "A", status: "CREATED", codAmount: 1000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null };
    const parcelB = { id: "hub-b", trackingNumber: "LTY-HUB-B", orderId: "OS-B", customerName: "B", status: "CREATED", codAmount: 2000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null };
    const changedScope = deferred<ReturnType<typeof parcelListResponse>>();
    let parcelRequests = 0;
    apiRawMock.mockImplementation((path: string) => {
      if (path.startsWith("/parcels?")) {
        return ++parcelRequests === 1 ? Promise.resolve(parcelListResponse([parcelA])) : changedScope.promise;
      }
      return Promise.resolve({ json: async () => ({ data: [] }), blob: async () => new Blob(), headers: new Headers() });
    });
    apiMock.mockImplementation((path: string) => Promise.resolve({ data: path === "/master-data" ? { shops: [], riders: [] } : [] }));

    renderPage();
    await screen.findByText("LTY-HUB-A");
    fireEvent.click(screen.getByRole("checkbox", { name: /select LTY-HUB-A/i }));
    expect(screen.getByText("selected parcels")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(parcelRequests).toBe(2));
    expect(screen.getByRole("button", { name: "Reschedule selected parcels" })).toBeDisabled();
    changedScope.resolve(parcelListResponse([parcelB]));

    await screen.findByText("LTY-HUB-B");
    expect(screen.queryByText("selected parcels")).not.toBeInTheDocument();
  });

  it("clears selection when pagination, sorting, and unified text search change", async () => {
    const parcelA = { id: "page-a", trackingNumber: "LTY-PAGE-A", orderId: "OS-A", customerName: "A", status: "CREATED", codAmount: 1000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null };
    const parcelB = { id: "page-b", trackingNumber: "LTY-PAGE-B", orderId: "OS-B", customerName: "B", status: "CREATED", codAmount: 2000, batch: { label: "Batch", shop: { name: "Shop" } }, rider: null };
    apiRawMock.mockImplementation((path: string) => {
      if (!path.startsWith("/parcels?")) return Promise.resolve({ json: async () => ({ data: [] }), blob: async () => new Blob(), headers: new Headers() });
      const params = new URLSearchParams(path.split("?")[1]);
      return Promise.resolve(parcelListResponse(params.get("page") === "2" ? [parcelB] : [parcelA], Number(params.get("page") ?? 1), 2, 2));
    });
    apiMock.mockImplementation((path: string) => Promise.resolve({ data: path === "/master-data" ? { shops: [], riders: [] } : [] }));

    renderPage();
    await screen.findByText("LTY-PAGE-A");
    fireEvent.click(screen.getByRole("checkbox", { name: /select LTY-PAGE-A/i }));
    expect(screen.getByText("selected parcels")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByText("selected parcels")).not.toBeInTheDocument();
    await screen.findByText("LTY-PAGE-B");
    fireEvent.click(screen.getByRole("checkbox", { name: /select LTY-PAGE-B/i }));
    expect(screen.getByText("selected parcels")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "OS Order ID" }));
    expect(screen.queryByText("selected parcels")).not.toBeInTheDocument();
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/sortBy=orderId/)));

    await screen.findByText("LTY-PAGE-A");
    fireEvent.click(screen.getByRole("checkbox", { name: /select LTY-PAGE-A/i }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search parcels" }), { target: { value: "OS-A" } });
    expect(screen.queryByText("selected parcels")).not.toBeInTheDocument();
    await waitFor(() => expect(apiRawMock).toHaveBeenCalledWith(expect.stringMatching(/q=OS-A/)), { timeout: 3000 });
  });

  it("keeps one visible search field and preserves legacy text filters until Clear all", async () => {
    mockParcelList([]);
    apiMock.mockImplementation((path: string) => Promise.resolve({ data: path === "/master-data" ? { shops: [], riders: [] } : [] }));
    renderPage("/operations/dispatch?queue=with-riders&q=LTY-SEARCH&orderId=LEGACY-ORDER&customerName=Legacy%20Customer&township=Hlaing&shopId=shop-1");

    expect(screen.getAllByRole("textbox", { name: "Search parcels" })).toHaveLength(1);
    expect(screen.queryByRole("textbox", { name: "OS Order ID" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Customer" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Township" })).not.toBeInTheDocument();

    await waitFor(() => {
      const request = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/parcels?")).at(-1)?.[0] as string;
      const params = new URLSearchParams(request.split("?")[1]);
      expect(params.get("q")).toBe("LTY-SEARCH");
      expect(params.get("orderId")).toBe("LEGACY-ORDER");
      expect(params.get("customerName")).toBe("Legacy Customer");
      expect(params.get("township")).toBe("Hlaing");
      expect(params.get("shopId")).toBe("shop-1");
      expect(params.get("queue")).toBe("with-riders");
    }, { timeout: 3000 });
    expect(screen.getByRole("group", { name: "Active filters" })).toHaveTextContent("OS Order ID: LEGACY-ORDER");
    expect(screen.getByRole("group", { name: "Active filters" })).toHaveTextContent("Customer: Legacy Customer");
    expect(screen.getByRole("group", { name: "Active filters" })).toHaveTextContent("Township: Hlaing");

    const advancedFilters = screen.getByRole("button", { name: /More filters/ });
    expect(advancedFilters).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(advancedFilters);
    expect(advancedFilters).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("group", { name: "Active filters" })).toHaveTextContent("OS Order ID: LEGACY-ORDER");

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => {
      const request = apiRawMock.mock.calls.filter(([path]) => path.startsWith("/parcels?")).at(-1)?.[0] as string;
      const params = new URLSearchParams(request.split("?")[1]);
      expect(params.get("queue")).toBe("with-riders");
      expect(params.has("q")).toBe(false);
      expect(params.has("orderId")).toBe(false);
      expect(params.has("customerName")).toBe(false);
      expect(params.has("township")).toBe(false);
      expect(params.has("shopId")).toBe(false);
    });
    expect(screen.queryByRole("group", { name: "Active filters" })).not.toBeInTheDocument();
  });

  it("offers a previewed void only for eligible parcels and authorized roles", async () => {
    const parcel = { id: "void-1", trackingNumber: "LTY-1", customerName: "Customer", status: "CREATED", codAmount: 0, deliveryFee: 0, batch: { id: "batch-1", label: "Batch", finalizedAt: "2026-10-01", shop: { name: "Shop" } }, rider: null };
    mockParcelList([parcel]);
    apiMock.mockImplementation((path: string) => path.endsWith("/void-preview")
      ? Promise.resolve({ data: { proposedObligationReduction: 0, currentOsBalance: 0, projectedOsBalance: 0, advancePaid: 0, availableOsCredit: 0, lastZeroing: null } })
      : Promise.resolve({ data: path === "/master-data" ? { shops: [], riders: [] } : [] }));
    const view = renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Void parcel entry LTY-1" }));
    expect(await screen.findByText(/OS outstanding:/)).toBeInTheDocument();
    expect(apiMock).toHaveBeenCalledWith("/parcels/void-1/void-preview");
    view.unmount();
    authState.role = "DISPATCHER";
    renderPage();
    await screen.findByText("LTY-1");
    expect(screen.queryByRole("button", { name: "Void parcel entry LTY-1" })).not.toBeInTheDocument();
  });
});
