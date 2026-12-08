import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import "@/i18n";
import { DispatchQueueTabs } from "./dispatch-queue-tabs";

describe("Dispatch queue navigation", () => {
  it("shows the active queue count and available overdue count without inventing other totals", () => {
    render(<DispatchQueueTabs activeQueue="with-riders" activeCount={18} overdueCount={4} onChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: "With riders 18" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "3+ days in hand 4" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "To assign" })).not.toHaveTextContent(/\d/);
  });

  it("uses the existing queue names when a user switches queues", () => {
    const onChange = vi.fn();
    render(<DispatchQueueTabs activeQueue="" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Return to OS" }));
    expect(onChange).toHaveBeenCalledWith("return-to-os");
  });
});
