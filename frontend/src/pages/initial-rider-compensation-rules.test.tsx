import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { api } from "@/lib/api";
import { InitialRiderCompensationRules } from "./initial-rider-compensation-rules";

vi.mock("@/lib/api", () => ({ api: vi.fn() }));
const apiMock = vi.mocked(api);

const townships = Array.from({ length: 740 }, (_, index) => ({
  id: `township-${index + 1}`,
  nameEn: `Township ${String(index + 1).padStart(3, "0")}`,
  deliveryFee: 4_000,
  district: { nameEn: "District", regionState: { nameEn: "Region" } },
}));

function renderRules() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><InitialRiderCompensationRules townships={townships} language="en" onRulesChange={vi.fn()} onValidityChange={vi.fn()} /></QueryClientProvider>);
}

describe("InitialRiderCompensationRules", () => {
  beforeEach(() => apiMock.mockReset());

  it("keeps the township picker searchable and bounds the rendered options", () => {
    renderRules();
    fireEvent.focus(screen.getByRole("combobox", { name: "Search townships" }));
    const listbox = screen.getByRole("listbox", { name: "Township options" });
    expect(within(listbox).getAllByRole("option")).toHaveLength(30);
    fireEvent.change(screen.getByRole("combobox", { name: "Search townships" }), { target: { value: "Township 740" } });
    expect(within(listbox).getAllByRole("option")).toHaveLength(1);
    expect(within(listbox).getByRole("option", { name: /Township 740/ })).toBeVisible();
  });

  it("supports keyboard township selection and exposes method-specific rule fields", () => {
    renderRules();
    const search = screen.getByRole("combobox", { name: "Search townships" });
    fireEvent.change(search, { target: { value: "Township 001" } });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByRole("heading", { name: /Township 001/ })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Compensation method — Township 001"), { target: { value: "HYBRID" } });
    expect(screen.getByLabelText("Fixed calculation — Township 001")).toBeInTheDocument();
    expect(screen.getByLabelText(/Base amount.*Township 001/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Percentage rate.*Township 001/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Fixed calculation — Township 001"), { target: { value: "BASE_PLUS_ADDITIONAL" } });
    expect(screen.getByLabelText(/Each additional parcel.*Township 001/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Remove compensation rule.*Township 001/ }));
    expect(screen.queryByRole("heading", { name: /Township 001/ })).not.toBeInTheDocument();
  });
});
