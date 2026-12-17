import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "./badge";

describe("shared semantic badge", () => {
  it("uses semantic variants with the shared compact shape token", () => {
    render(<Badge variant="success">Delivered</Badge>);
    const badge = screen.getByText("Delivered");
    expect(badge.className).toContain("bg-[var(--color-success-subtle)]");
    expect(badge.className).toContain("rounded-[var(--radius-small)]");
    expect(badge.className).toContain("text-[length:var(--type-xs)]");
  });
});
