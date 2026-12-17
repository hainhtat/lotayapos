import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TownshipMultiSelect } from "./township-multi-select";

const options = [
  { id: "kamayut", label: "Yangon · Kamayut · Kamayut", searchText: "ကမာရွတ်" },
  { id: "sanchaung", label: "Yangon · Ahlone · Sanchaung", searchText: "စမ်းချောင်း" },
  { id: "hlaing", label: "Yangon · Hlaing · Hlaing", searchText: "လှိုင်" },
];
const strings = {
  search: "Search townships",
  selectAll: "Select all",
  clearAll: "Clear all",
  selectedCount: (count: number) => `${count} selected`,
  loading: "Loading townships…",
  loadError: "Could not load townships.",
  noTownships: "No townships available.",
  noMatches: "No townships match.",
  retry: "Retry",
  remove: (label: string) => `Remove ${label}`,
};

describe("Dispatch township multi-select", () => {
  it("searches master data, selects multiple townships, and removes one selection", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<TownshipMultiSelect id="desktop-townships" label="Township" options={options} selectedIds={[]} onChange={onChange} strings={strings} />);

    await user.click(screen.getByRole("button", { name: "Township, 0 selected" }));
    expect(screen.getByRole("dialog", { name: "Township" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Township: Search townships" })).toHaveFocus();
    await user.type(screen.getByRole("searchbox", { name: "Township: Search townships" }), "စမ်း");
    expect(screen.getByLabelText("Yangon · Ahlone · Sanchaung")).toBeInTheDocument();
    expect(screen.queryByLabelText("Yangon · Kamayut · Kamayut")).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Yangon · Ahlone · Sanchaung" }));
    expect(onChange).toHaveBeenLastCalledWith(["sanchaung"]);

    rerender(<TownshipMultiSelect id="desktop-townships" label="Township" options={options} selectedIds={["kamayut", "sanchaung"]} onChange={onChange} strings={strings} />);
    expect(screen.getByRole("button", { name: "Township, 2 selected" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove Yangon · Ahlone · Sanchaung" }));
    expect(onChange).toHaveBeenLastCalledWith(["kamayut"]);
  });

  it("selects all filtered results and clears selections", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<TownshipMultiSelect id="mobile-townships" label="Township" options={options} selectedIds={[]} onChange={onChange} strings={strings} className="w-full" />);
    await user.click(screen.getByRole("button", { name: "Township, 0 selected" }));
    await user.type(screen.getByRole("searchbox", { name: "Township: Search townships" }), "Hlaing");
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(onChange).toHaveBeenLastCalledWith(["hlaing"]);

    rerender(<TownshipMultiSelect id="mobile-townships" label="Township" options={options} selectedIds={["kamayut", "hlaing"]} onChange={onChange} strings={strings} className="w-full" />);
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.getByRole("dialog", { name: "Township" })).toBeInTheDocument();
  });

  it("closes with Escape and returns focus to the selector trigger", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TownshipMultiSelect id="townships" label="Township" options={options} selectedIds={[]} onChange={onChange} strings={strings} />);

    const trigger = screen.getByRole("button", { name: "Township, 0 selected" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("searchbox", { name: "Township: Search townships" })).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(screen.getByRole("checkbox", { name: "Yangon · Kamayut · Kamayut" })).toHaveFocus();
    await user.keyboard(" ");
    expect(onChange).toHaveBeenLastCalledWith(["kamayut"]);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Township" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("renders outside clipped containers and repositions above the trigger near the viewport edge", async () => {
    const user = userEvent.setup();
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 360 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
    const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
      if (this.tagName === "BUTTON" && this.getAttribute("aria-haspopup") === "dialog") {
        return new DOMRect(280, 520, 72, 40);
      }
      return new DOMRect(0, 0, 0, 0);
    });

    try {
      render(<div style={{ overflow: "hidden", height: 100 }}><TownshipMultiSelect id="townships" label="Township" options={options} selectedIds={[]} onChange={vi.fn()} strings={strings} /></div>);
      await user.click(screen.getByRole("button", { name: "Township, 0 selected" }));
      const popover = screen.getByRole("dialog", { name: "Township" });
      expect(popover.parentElement).toBe(document.body);
      expect(popover).toHaveStyle({ position: "fixed", left: "96px", top: "272px", width: "256px" });
      expect(popover.className).toContain("overflow-hidden");
      expect(within(popover).getByRole("group", { name: "Township" }).className).toContain("overflow-y-auto");
    } finally {
      bounds.mockRestore();
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: originalHeight });
    }
  });

  it("keeps the picker inside the native dialog top layer when used in a mobile filter sheet", async () => {
    const user = userEvent.setup();
    render(<dialog open aria-label="Mobile filters"><TownshipMultiSelect id="mobile-townships" label="Township" options={options} selectedIds={[]} onChange={vi.fn()} strings={strings} /></dialog>);

    await user.click(screen.getByRole("button", { name: "Township, 0 selected" }));
    const picker = screen.getByRole("dialog", { name: "Township" });
    expect(picker.parentElement?.tagName).toBe("DIALOG");
    expect(screen.getByRole("searchbox", { name: "Township: Search townships" })).toBeInTheDocument();
  });

  it("moves from search into the option list with Arrow Down", async () => {
    const user = userEvent.setup();
    render(<TownshipMultiSelect id="townships" label="Township" options={options} selectedIds={[]} onChange={vi.fn()} strings={strings} />);
    await user.click(screen.getByRole("button", { name: "Township, 0 selected" }));
    const search = screen.getByRole("searchbox", { name: "Township: Search townships" });
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("checkbox", { name: "Yangon · Kamayut · Kamayut" })).toHaveFocus();
    expect(search).not.toHaveFocus();
  });

  it("shows loading, empty and failure states with retry", () => {
    const onRetry = vi.fn();
    const { rerender } = render(<TownshipMultiSelect id="townships" label="Township" options={[]} selectedIds={[]} onChange={vi.fn()} loading strings={strings} />);
    fireEvent.click(screen.getByRole("button", { name: "Township, 0 selected" }));
    expect(screen.getByRole("status")).toHaveTextContent("Loading townships");
    rerender(<TownshipMultiSelect id="townships" label="Township" options={[]} selectedIds={[]} onChange={vi.fn()} strings={strings} />);
    expect(screen.getByText("No townships available.")).toBeInTheDocument();
    rerender(<TownshipMultiSelect id="townships" label="Township" options={options} selectedIds={[]} onChange={vi.fn()} error onRetry={onRetry} strings={strings} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load townships");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
