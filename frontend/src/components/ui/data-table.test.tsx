import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DataTable } from "./data-table";
import { Pagination } from "./pagination";
import { Tabs } from "./tabs";

describe("shared data presentation primitives", () => {
  it("renders an accessible compact table with row and column headers", () => {
    render(<DataTable label="Parcels" rows={[{ id: "LTY-1", cod: "50,000" }]} getRowKey={(row) => row.id} columns={[
      { id: "tracking", header: "Tracking", cell: (row) => row.id },
      { id: "cod", header: "COD", align: "right", cell: (row) => row.cod },
    ]} />);
    const table = screen.getByRole("table", { name: "Parcels" });
    expect(within(table).getByRole("columnheader", { name: "COD" })).toHaveClass("text-right");
    expect(within(table).getByRole("rowheader", { name: "LTY-1" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "50,000" })).toHaveClass("tabular-nums");
  });

  it("keeps the identity column sticky inside an independent horizontal scroller when requested", () => {
    render(<DataTable label="Riders" stickyFirstColumn rows={[{ id: "Ada" }]} getRowKey={(row) => row.id} columns={[
      { id: "identity", header: "Rider", cell: (row) => row.id },
      { id: "hub", header: "Hub", cell: () => "Main hub" },
    ]} />);
    const table = screen.getByRole("table", { name: "Riders" });
    expect(table.parentElement).toHaveClass("overflow-x-auto", "overscroll-x-contain");
    expect(within(table).getByRole("columnheader", { name: "Rider" })).toHaveClass("sticky", "left-0");
    expect(within(table).getByRole("rowheader", { name: "Ada" })).toHaveClass("sticky", "left-0");
  });

  it("provides labeled tab selection and working pagination callbacks", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    function Harness() {
      const [value, setValue] = useState("open");
      return <><Tabs id="queue-tabs" label="Parcel queues" value={value} onValueChange={setValue} items={[{ id: "open", label: "Open", badge: 5 }, { id: "closed", label: "Closed" }]} /><div id={`queue-tabs-panel-${value}`} role="tabpanel" aria-labelledby={`queue-tabs-tab-${value}`}>{value} parcels</div><Pagination page={2} pageCount={4} onPageChange={onPageChange} label="Parcel pagination" /></>;
    }
    render(<Harness />);
    const tabs = screen.getByRole("tablist", { name: "Parcel queues" });
    await user.click(within(tabs).getByRole("tab", { name: "Closed" }));
    expect(within(tabs).getByRole("tab", { name: "Closed" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("closed parcels");
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(onPageChange).toHaveBeenCalledWith(3);
    expect(screen.getByLabelText("Parcel pagination")).toHaveTextContent("Page 2 of 4");
  });

  it("supports roving arrow and Home/End keyboard navigation for tabs", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = useState("one");
      return <Tabs id="keyboard-tabs" label="Keyboard tabs" value={value} onValueChange={setValue} items={[{ id: "one", label: "One" }, { id: "two", label: "Two" }, { id: "three", label: "Three" }]} />;
    }
    render(<Harness />);
    const one = screen.getByRole("tab", { name: "One" });
    const two = screen.getByRole("tab", { name: "Two" });
    const three = screen.getByRole("tab", { name: "Three" });
    expect(one).toHaveAttribute("tabindex", "0");
    expect(two).toHaveAttribute("tabindex", "-1");
    one.focus();
    await user.keyboard("{ArrowRight}");
    expect(two).toHaveFocus();
    expect(two).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(three).toHaveFocus();
    await user.keyboard("{Home}");
    expect(one).toHaveFocus();
  });
});
