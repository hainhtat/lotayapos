import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Input, Select, Textarea } from "./input";

describe("shared form controls", () => {
  it("preserves labels and refs with the shared input treatment", () => {
    const ref = createRef<HTMLInputElement>();
    render(<label>Search<Input ref={ref} aria-label="Search parcels" leadingIcon={<span>⌕</span>} /></label>);
    expect(screen.getByRole("textbox", { name: "Search parcels" })).toBe(ref.current);
    expect(ref.current?.className).toContain("bg-[var(--color-surface)]");
    expect(ref.current?.className).toContain("focus-visible:ring-2");
  });

  it("provides matching select and multiline controls", () => {
    render(<><Select aria-label="Township"><option>Kamayut</option></Select><Textarea aria-label="Notes" /></>);
    expect(screen.getByRole("combobox", { name: "Township" }).className).toContain("rounded-[var(--radius-large)]");
    expect(screen.getByRole("textbox", { name: "Notes" }).className).toContain("resize-y");
  });
});
