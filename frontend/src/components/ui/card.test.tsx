import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./card";

describe("shared card surfaces", () => {
  it("composes accessible content with semantic surface tokens", () => {
    render(<Card><CardHeader><CardTitle>Batch summary</CardTitle><CardDescription>Today's operation</CardDescription></CardHeader><CardContent>128 parcels</CardContent></Card>);
    expect(screen.getByRole("heading", { name: "Batch summary" })).toBeInTheDocument();
    expect(screen.getByText("128 parcels")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Batch summary" }).parentElement?.parentElement?.className).toContain("bg-[var(--color-surface)]");
  });
});
