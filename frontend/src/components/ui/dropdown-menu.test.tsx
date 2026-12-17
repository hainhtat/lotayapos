import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DropdownMenu } from "./dropdown-menu";

describe("native disclosure dropdown", () => {
  it("exposes ordinary links and buttons and closes after an action", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<DropdownMenu label="More actions" items={[{ id: "retry", label: "Retry", onSelect }, { id: "report", label: "Report", href: "/reports" }, { id: "disabled", label: "Disabled", disabled: true, onSelect }]} />);
    await user.click(screen.getByText("More actions"));
    const disclosure = screen.getByText("More actions").closest("details")!;
    expect(disclosure).toHaveAttribute("open");
    expect(within(disclosure).getByRole("button", { name: "Retry" })).toBeEnabled();
    expect(within(disclosure).getByRole("link", { name: "Report" })).toHaveAttribute("href", "/reports");
    expect(within(disclosure).getByRole("button", { name: "Disabled" })).toBeDisabled();
    await user.click(within(disclosure).getByRole("button", { name: "Retry" }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(disclosure).not.toHaveAttribute("open");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
