import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { ManifestDraftWorkspace } from "./manifest-draft-workspace";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("./manifest-draft-api", () => ({
  listManifestDrafts: async () => [],
  getManifestDraft: async () => ({
    id: "draft", revision: 1, amountInterpretation: "COD",
    reconciliation: { declaredCount: 1, declaredTotal: 1000, totalKind: "UNSPECIFIED", extractedTotal: 1000 },
    rows: [{ id: "row", sourcePage: 1, sourceRow: 1, customerName: "Test", address: "Address", codAmount: 1000, status: "READY", issues: [], evidence: { amountKind: "UNSPECIFIED" } }],
  }),
  uploadManifestDraft: vi.fn(), confirmManifestDraft: vi.fn(), setManifestAmountKind: vi.fn(), updateManifestDraftRow: vi.fn(),
}));
beforeEach(() => { localStorage.clear(); localStorage.setItem("manifest-draft:batch", "draft"); });
it("shows persisted COD confirmation and extracted amount independently of the declared total", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ManifestDraftWorkspace batchId="batch" townships={[]} /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByText("manifestDraftCodConfirmed")).toBeInTheDocument());
  expect(screen.getByText("manifestDraftExtractedCod")).toBeInTheDocument();
  expect(screen.queryByText("manifestAmountMeaning")).not.toBeInTheDocument();
  expect(screen.getByText("manifestDraftDeclaredCodStatus", { exact: false })).toHaveTextContent("manifestDraftUnknown");
});
