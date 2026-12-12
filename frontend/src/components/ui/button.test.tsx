import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("applies shared primary and responsive compact sizing", () => {
    render(<Button variant="primary" size="compact">Assign</Button>);
    const button = screen.getByRole("button", { name: "Assign" });
    expect(button.className).toContain("bg-[var(--color-action-primary)]");
    expect(button.className).toContain("text-[var(--color-action-primary-text)]");
    expect(button.className).toContain("h-[var(--control-height-large)]");
    expect(button.className).toContain("lg:h-[var(--control-height-compact)]");
    expect(button.className).toContain("rounded-[var(--radius-large)]");
  });

  it("provides a restrained charcoal emphasis variant", () => {
    render(<Button variant="dark" size="compact">Link parcels</Button>);
    const button = screen.getByRole("button", { name: "Link parcels" });
    expect(button.className).toContain("bg-[var(--color-charcoal)]");
    expect(button.className).toContain("text-white");
    expect(button.className).toContain("h-[var(--control-height-large)]");
    expect(button.className).toContain("focus-visible:outline");
    expect(button.className).toContain("disabled:opacity-50");
  });

  it("provides square, touch-friendly icon sizing", () => {
    render(<Button variant="icon" size="icon" aria-label="Close">×</Button>);
    const button = screen.getByRole("button", { name: "Close" });
    expect(button.className).toContain("size-[var(--control-height-large)]");
    expect(button.className).toContain("sm:size-[var(--control-size-icon)]");
    expect(button.className).toContain("p-0");
  });

  it("provides a compact square icon size for dense desktop tables", () => {
    render(<Button variant="icon" size="compactIcon" aria-label="History">×</Button>);
    const button = screen.getByRole("button", { name: "History" });
    expect(button.className).toContain("size-[var(--control-height-large)]");
    expect(button.className).toContain("lg:size-[var(--control-size-icon-compact)]");
  });
});
