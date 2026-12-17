import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { DispatchTable } from "./dispatch-table";

describe("Dispatch table", () => {
  afterEach(() => { Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 }); });
  it("labels the row-number column without an unresolved interpolation token", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 });
    render(<MemoryRouter><DispatchTable visible={[]} selected={[]} allSelected={false} canDispatchEdit={false} canVoid={false} sortBy="" sortDirection="asc" riders={[]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole("columnheader", { name: "#" })).toBeInTheDocument();
    expect(screen.queryByText(/\{\{number\}\}/)).not.toBeInTheDocument();
  });
  it("shows visible linked members together without claiming other pages are complete", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 });
    const parcel = (id: string, groupId?: string) => ({ id, trackingNumber: id, customerName: "Customer", status: "ASSIGNED", codAmount: 1000, deliveryFee: 4000, batch: { label: "Batch", shop: { name: "Shop" } }, linkGroup: groupId ? { id: groupId, address: "Road", baseDeliveryFee: 4000, totalDeliveryFee: 5000 } : null });
    render(<MemoryRouter><DispatchTable visible={[parcel("LTY-1", "group"), parcel("LTY-3"), parcel("LTY-2", "group")]} selected={[]} allSelected={false} canDispatchEdit={false} canVoid={false} sortBy="deliveryFee" sortDirection="asc" riders={[]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={vi.fn()} /></MemoryRouter>);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("LTY-1"), expect.stringContaining("LTY-2"), expect.stringContaining("LTY-3")]);
    expect(rows[0]).toHaveTextContent("Σ 5,000");
    expect(rows[0].querySelector('td:nth-child(3) [role="img"]')).toHaveAttribute("title", "Linked: 2 shown · Shared fee 5,000 MMK");
    expect(rows[0].querySelector('td:first-child > span[aria-hidden="true"]')).toBeInTheDocument();
    expect(rows[0].querySelector('td:first-child > span[aria-hidden="true"]')).toHaveClass("border-[var(--color-brand)]", "border-l-2");
    expect(rows[0]).toHaveClass("bg-[var(--color-brand-subtle)]/25");
    expect(rows[1].querySelector('td:first-child > span[aria-hidden="true"]')).toBeInTheDocument();
    expect(rows[2].querySelector('td:first-child > span[aria-hidden="true"]')).not.toBeInTheDocument();
    expect(screen.getByText(/Other group members may be on another page/)).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Link" })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Fee" })).toHaveAttribute("aria-sort", "none");
    expect(rows[0].querySelectorAll("td")[8]).toHaveTextContent("Σ 5,000");
    expect(rows[1].querySelectorAll("td")[8]).toHaveTextContent("—");
    expect(rows[0].querySelectorAll("td")[10]).toHaveTextContent("—");
  });
  it("keeps a lone visible linked parcel at normal row height with its fee in the fee column", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 });
    const parcel = { id: "linked-1", orderId: "2", trackingNumber: "LTY-2090", customerName: "Customer", status: "OUT_FOR_DELIVERY", codAmount: 35600, deliveryFee: 4000, batch: { label: "Batch", shop: { name: "Shop" } }, linkGroup: { id: "group", address: "Road", baseDeliveryFee: 4000, totalDeliveryFee: 5500 } };
    render(<MemoryRouter><DispatchTable visible={[parcel]} selected={[]} allSelected={false} canDispatchEdit={false} canVoid={false} sortBy="orderId" sortDirection="asc" riders={[]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={vi.fn()} /></MemoryRouter>);
    const row = screen.getAllByRole("row")[1]!;
    expect(row.querySelectorAll("td")[2]).not.toHaveTextContent("1 shown");
    expect(row.querySelector('td:nth-child(3) [role="img"]')).toHaveAttribute("title", "Linked: 1 shown · Shared fee 5,500 MMK");
    expect(row.querySelectorAll("td")[8]).toHaveTextContent("Σ 5,500");
  });
  it("keeps a rescheduled tracking cue compact and shows its details on hover", () => {
    const parcel = { id: "parcel-rescheduled", orderId: "22", trackingNumber: "LTY-2038", customerName: "Customer", status: "OUT_FOR_DELIVERY", reasonCode: "DATE_CHANGE", plannedDeliveryDate: "2026-10-10T00:00:00.000Z", codAmount: 106000, deliveryFee: 4000, batch: { label: "Batch", shop: { name: "Shop" } }, linkGroup: null };
    render(<MemoryRouter><DispatchTable visible={[parcel]} selected={[]} allSelected={false} canDispatchEdit={false} canVoid={false} sortBy="" sortDirection="asc" riders={[]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={vi.fn()} /></MemoryRouter>);
    const tracking = screen.getByRole("button", { name: /View parcel details LTY-2038\. Customer requested/i });
    expect(tracking).toHaveAttribute("title", expect.stringContaining("106,000 MMK"));
    expect(tracking).toHaveAttribute("title", expect.stringContaining("2026-10-10"));
    expect(tracking).toHaveClass("text-amber-700");
    expect(screen.getByText("Customer requested another delivery day")).toBeVisible();
  });
  it("uses a compact parcel list on phone-sized viewports", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const parcel = { id: "mobile-parcel", trackingNumber: "LTY-MOBILE-1", orderId: "OS-1", customerName: "Mobile Customer", customerPhone: "09123456789", status: "OUT_FOR_DELIVERY", codAmount: 24000, deliveryFee: 3000, batch: { label: "Today", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider One" } } };
    render(<MemoryRouter><DispatchTable visible={[parcel]} selected={[]} allSelected={false} canDispatchEdit={true} canVoid={false} sortBy="" sortDirection="asc" riders={[{id:"rider-1",user:{name:"Rider One"}}]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole("list", { name: "Dispatch parcels" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText("Mobile Customer")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Parcel details and actions"));
    expect(screen.getByRole("link", { name: "09123456789" })).toHaveAttribute("href", "tel:09123456789");
    expect(screen.getByLabelText("Status LTY-MOBILE-1")).toBeInTheDocument();
  });
  it("presents the Lotaya tracking number before the external Order ID", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 });
    const parcel = { id: "identity-1", trackingNumber: "LTY-UNIFIED-1", orderId: "116", customerName: "Customer", customerPhone: "09123456789", status: "CREATED", codAmount: 1000, deliveryFee: 100, batch: { label: "Today", shop: { name: "Shop" } }, linkGroup: null };
    const onSort = vi.fn();
    render(<MemoryRouter><DispatchTable visible={[parcel]} selected={[]} allSelected={false} canDispatchEdit={false} canVoid={false} sortBy="" sortDirection="asc" riders={[]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={onSort} /></MemoryRouter>);
    const headers = screen.getAllByRole("columnheader").map((header) => header.textContent);
    expect(headers.indexOf("Tracking")).toBeLessThan(headers.indexOf("OS Order ID"));
    const row = screen.getAllByRole("row")[1]!;
    expect(row).toHaveTextContent("LTY-UNIFIED-1");
    expect(row).toHaveTextContent("116");
    expect(row).toHaveTextContent("09123456789");
    fireEvent.click(screen.getByRole("button", { name: "OS Order ID" }));
    expect(onSort).toHaveBeenCalledWith("orderId");
  });

  it("keeps long parcel values accessible and switches layout when the viewport is resized", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
    const parcel = {
      id: "long-values",
      trackingNumber: "LTY-2026-000123456789",
      orderId: "OS-ORDER-REFERENCE-WITH-A-LONG-UNIQUE-TAIL-987654321",
      customerName: "Customer Name With A Long Family And Given Name",
      customerPhone: "091234567890123",
      township: "Township Name With A Long Descriptive Suffix",
      status: "CREATED",
      codAmount: 987654321,
      deliveryFee: 123456,
      batch: { label: "Today", shop: { name: "Online Shop Merchant Name With A Long Legal Suffix" } },
      linkGroup: null,
    };
    render(<MemoryRouter><DispatchTable visible={[parcel]} selected={[]} allSelected={false} canDispatchEdit={false} canVoid={false} sortBy="" sortDirection="asc" riders={[]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={vi.fn()} /></MemoryRouter>);

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Dispatch parcels" })).not.toBeInTheDocument();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("table")).toBeInTheDocument();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("table")).toBeInTheDocument();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 });
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText(parcel.trackingNumber)).toHaveAttribute("title", parcel.trackingNumber);
    expect(screen.getByText(parcel.orderId)).toHaveAttribute("title", parcel.orderId);
    expect(screen.getByText(parcel.customerName)).toHaveAttribute("title", parcel.customerName);
    expect(screen.getByRole("link", { name: parcel.customerPhone })).toHaveAttribute("title", parcel.customerPhone);
    expect(screen.getByText(parcel.township)).toHaveAttribute("title", parcel.township);
    expect(screen.getByText(parcel.batch.shop.name)).toHaveAttribute("title", parcel.batch.shop.name);
    expect(screen.getByText("987,654,321").closest("td")).toHaveClass("text-right");
    expect(screen.getByText("123,456").closest("td")).toHaveClass("text-right");
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("list", { name: "Dispatch parcels" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(parcel.trackingNumber)).toBeVisible();
    expect(screen.getByText(parcel.customerName)).toBeVisible();

    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("list", { name: "Dispatch parcels" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("keeps sorting available and accessible in the responsive card layout", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    const parcel = { id: "sort-card", trackingNumber: "LTY-SORT-1", customerName: "Customer", status: "CREATED", codAmount: 1000, deliveryFee: 100, batch: { label: "Today", shop: { name: "Shop" } }, linkGroup: null };
    const onSort = vi.fn();
    render(<MemoryRouter><DispatchTable visible={[parcel]} selected={[]} allSelected={false} canDispatchEdit={false} canVoid={false} sortBy="trackingNumber" sortDirection="desc" riders={[]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={onSort} /></MemoryRouter>);
    const sortGroup = screen.getByRole("group", { name: "Sort by" });
    expect(screen.getByRole("button", { name: "Tracking, Descending" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "OS Order ID" }));
    expect(onSort).toHaveBeenCalledWith("orderId");
    expect(sortGroup).toBeInTheDocument();
  });

  it("exposes a current-page select-all control in the responsive card layout", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    const parcel = { id: "select-card", trackingNumber: "LTY-SELECT-1", customerName: "Customer", status: "CREATED", codAmount: 1000, deliveryFee: 100, batch: { label: "Today", shop: { name: "Shop" } }, linkGroup: null };
    const onToggleAll = vi.fn();
    render(<MemoryRouter><DispatchTable visible={[parcel]} selected={[]} allSelected={false} canDispatchEdit={false} canVoid={false} sortBy="" sortDirection="asc" riders={[]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={onToggleAll} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={vi.fn()} /></MemoryRouter>);
    const selectAll = screen.getByRole("checkbox", { name: "Select all" });
    expect(selectAll).not.toBeChecked();
    fireEvent.click(selectAll);
    expect(onToggleAll).toHaveBeenCalledTimes(1);
  });

  it("keeps parcel-specific accessible names for card actions", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    const parcel = { id: "card-actions", trackingNumber: "LTY-CARD-1", customerName: "Customer", status: "DELIVERED", collectionMode: "RIDER_CASH", codAmount: 1000, deliveryFee: 100, batch: { label: "Today", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider One" } }, linkGroup: null };
    const linkedParcel = { ...parcel, id: "card-paid", trackingNumber: "LTY-PAID-1", linkGroup: { id: "group", address: "Road", baseDeliveryFee: 100, totalDeliveryFee: 100 } };
    const onEdit = vi.fn();
    render(<MemoryRouter><DispatchTable visible={[parcel, linkedParcel]} selected={[]} allSelected={false} canDispatchEdit={true} canVoid={false} sortBy="" sortDirection="asc" riders={[{id:"rider-1",user:{name:"Rider One"}}]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={onEdit} onVoid={vi.fn()} onSort={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Field history LTY-CARD-1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Correct rider LTY-CARD-1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /paid to OS LTY-PAID-1/i })).toBeInTheDocument();
    const edit = screen.getByRole("button", { name: "Edit parcel LTY-CARD-1" });
    expect(edit).toBeEnabled();
    fireEvent.click(edit);
    expect(onEdit).toHaveBeenCalledWith(parcel);
  });

  it("keeps parcel-labeled rider and status controls discoverable but disabled for read-only roles", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    const parcel = { id: "read-only-card", trackingNumber: "LTY-READ-1", customerName: "Customer", status: "ASSIGNED", codAmount: 1000, deliveryFee: 100, batch: { label: "Today", shop: { name: "Shop" } }, rider: { id: "rider-1", user: { name: "Rider One" } }, linkGroup: null };
    render(<MemoryRouter><DispatchTable visible={[parcel]} selected={[]} allSelected={false} canDispatchEdit={false} canVoid={false} sortBy="" sortDirection="asc" riders={[{id:"rider-1",user:{name:"Rider One"}}]} riderPending={false} statusPending={false} correctRiderPending={false} paidToOsPending={false} onToggleAll={vi.fn()} onToggleOne={vi.fn()} onRiderChange={vi.fn()} onStatusChange={vi.fn()} onHistory={vi.fn()} onCorrectRider={vi.fn()} onPaidToOs={vi.fn()} onEdit={vi.fn()} onVoid={vi.fn()} onSort={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole("combobox", { name: "Rider LTY-READ-1" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Status LTY-READ-1" })).toBeDisabled();
  });
});
