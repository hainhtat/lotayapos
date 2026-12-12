import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { RiderCompensationRulesPage } from "./rider-compensation-rules-page";

const apiMock = vi.hoisted(() => vi.fn());
const MockApiError = vi.hoisted(() => class MockApiError extends Error {
  constructor(message: string, public readonly code?: string, public readonly status?: number) {
    super(message);
  }
});
vi.mock("@/lib/api", () => ({
  api: apiMock,
  ApiError: MockApiError,
}));
vi.mock("@/app/auth", () => ({ useAuth: () => ({ user: { id: "finance-1", role: "FINANCE" } }) }));

const rule = {
  id: "rule-open-ended",
  riderId: "rider-1",
  townshipId: "township-1",
  version: 1,
  method: "PERCENTAGE",
  percentageRateBps: 4000,
  effectiveFrom: "2026-01-01",
  effectiveTo: null,
  status: "ACTIVE",
  active: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  rider: { id: "rider-1", payModel: "PERCENTAGE", variableCompensationEnabled: false, user: { name: "Aye Aye" } },
  township: { id: "township-1", code: "T-1", nameEn: "Central", nameMy: "အလယ်ပိုင်း" },
  createdBy: { name: "Finance User" },
};

function renderPage(initialEntry = "/finance/rider-compensation-rules") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={[initialEntry]}><QueryClientProvider client={queryClient}><RiderCompensationRulesPage /></QueryClientProvider></MemoryRouter>);
}

describe("RiderCompensationRulesPage scheduled successor validation", () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockImplementation((path: string) => {
      if (path === "/finance/rider-compensation-rules") return Promise.resolve({ data: [rule] });
      if (path === "/master-data") return Promise.resolve({ data: { riders: [{ id: "rider-1", payModel: "PERCENTAGE", variableCompensationEnabled: false, user: { name: "Aye Aye" } }] } });
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [rule.township] });
      return Promise.resolve({ data: [] });
    });
  });

  it("shows the localized overlap validation after a successor request is rejected", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "New version" }));
    await user.clear(screen.getByLabelText("Effective from"));
    await user.type(screen.getByLabelText("Effective from"), "2027-02-01");
    apiMock.mockImplementation((path: string) => {
      if (path === "/finance/rider-compensation-rules") return Promise.resolve({ data: [rule] });
      if (path === "/master-data") return Promise.resolve({ data: { riders: [{ id: "rider-1", payModel: "PERCENTAGE", variableCompensationEnabled: false, user: { name: "Aye Aye" } }] } });
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [rule.township] });
      if (path === "/finance/rider-compensation-rules/rule-open-ended/versions") {
        return Promise.reject(new MockApiError("overlap", "COMPENSATION_RULE_OVERLAP", 409));
      }
      return Promise.resolve({ data: [] });
    });

    await user.click(screen.getByRole("button", { name: "Save new version" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("This period overlaps another active rule for this rider and township. Choose a non-overlapping date.");
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith(
      "/finance/rider-compensation-rules/rule-open-ended/versions",
      expect.objectContaining({ method: "POST" }),
    ));
  });

  it("scopes the existing manager to a rider when entered from Rider management", async () => {
    renderPage("/finance/rider-compensation-rules?riderId=rider-1");

    expect(await screen.findByText("Managing compensation for Aye Aye")).toBeVisible();
    const riderSelect = screen.getByRole("combobox", { name: "Rider" });
    expect(riderSelect).toHaveValue("rider-1");
    expect(riderSelect).toBeDisabled();
    expect(screen.getByRole("link", { name: "View all rider rules" })).toHaveAttribute("href", "/finance/rider-compensation-rules");
  });

  it("keeps the rider-context rule list and salary opt-in section scoped to that rider", async () => {
    const salaryRule = {
      ...rule,
      id: "rule-rider-2",
      riderId: "rider-2",
      rider: { id: "rider-2", payModel: "SALARY", variableCompensationEnabled: false, user: { name: "Bee Salary" } },
      township: { id: "township-2", code: "T-2", nameEn: "South", nameMy: "တောင်ပိုင်း" },
    };
    apiMock.mockImplementation((path: string) => {
      if (path === "/finance/rider-compensation-rules") return Promise.resolve({ data: [rule, salaryRule] });
      if (path === "/master-data") return Promise.resolve({ data: { riders: [
        { id: "rider-1", payModel: "PERCENTAGE", variableCompensationEnabled: false, user: { name: "Aye Aye" } },
        { id: "rider-2", payModel: "SALARY", variableCompensationEnabled: false, user: { name: "Bee Salary" } },
        { id: "rider-3", payModel: "SALARY", variableCompensationEnabled: true, user: { name: "Other Salary" } },
      ] } });
      if (path === "/master-data/locations/townships") return Promise.resolve({ data: [rule.township, salaryRule.township] });
      return Promise.resolve({ data: [] });
    });

    renderPage("/finance/rider-compensation-rules?riderId=rider-2");

    const articles = await screen.findAllByRole("article");
    expect(articles).toHaveLength(1);
    expect(articles[0]).toHaveTextContent("Bee Salary");
    expect(articles[0]).not.toHaveTextContent("Aye Aye");
    const salarySection = screen.getByRole("region", { name: "Salary rider variable compensation" });
    expect(within(salarySection).getByText("Bee Salary")).toBeInTheDocument();
    expect(within(salarySection).queryByText("Other Salary")).not.toBeInTheDocument();
  });
});
