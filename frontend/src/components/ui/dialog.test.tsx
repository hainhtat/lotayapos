import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Dialog, Drawer } from "./dialog";

function DialogHarness() {
  const [open, setOpen] = useState(false);
  return <><button onClick={() => setOpen(true)}>Open</button><Dialog open={open} onOpenChange={setOpen} title="Confirm action" closeLabel="Close dialog"><button onClick={() => setOpen(false)}>Cancel</button><button onClick={() => setOpen(false)}>Confirm</button></Dialog></>;
}

describe("accessible overlay primitives", () => {
  it("moves focus inside, contains Tab navigation, and restores trigger focus after Escape", async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    const trigger = screen.getByRole("button", { name: "Open" });
    await user.click(trigger);
    expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
    await user.keyboard("{Tab}");
    expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();
    const dialogLayer = screen.getByRole("dialog").parentElement;
    await user.keyboard("{Escape}");
    expect(dialogLayer).toHaveAttribute("data-state", "closed");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Confirm action" })).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });

  it("closes when the backdrop is clicked", async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(screen.getByRole("dialog").parentElement!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("renders the drawer as a responsive dialog with the same dismissal behavior", async () => {
    const user = userEvent.setup();
    function Harness() { const [open, setOpen] = useState(true); return <Drawer open={open} onOpenChange={setOpen} title="Parcel details" closeLabel="Close drawer"><button>Done</button></Drawer>; }
    render(<Harness />);
    const dialog = screen.getByRole("dialog", { name: "Parcel details" });
    expect(dialog.className).toContain("md:inset-y-0");
    expect(dialog.className).toContain("max-h-[min(88dvh");
    await user.click(screen.getByRole("button", { name: "Close drawer" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
