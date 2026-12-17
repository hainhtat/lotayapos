import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ManifestReviewTable } from "./manifest-review-table";
import type { ManifestPreview } from "./batch-detail-types";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: "en" } }) }));

const preview: ManifestPreview = {
  rows: [{ orderId: "1", customerName: "မေ", address: "လှိုင်", customerPhone: "", townshipId: "", districtId: "", regionStateId: "", zoneId: "", codAmount: "1000", sourcePage: 1, confidence: 0.55, warnings: ["CHECK_MYANMAR_TEXT"] }],
  pageCount: 1, truncated: false, extraction: "LOCAL_TEXT", saved: false,
  reconciliation: { declaredCount: 1, declaredTotal: 2000, extractedCount: 1, validatedCount: 1, extractedTotal: 1000 },
};

describe("manifest reconciliation", () => {
  it("does not ask for identity confirmation for a recognized order number", () => {
    const structured: ManifestPreview = {
      ...preview,
      rows: [{ ...preview.rows[0]!, orderId: "8", evidence: {
        reference: "8", sourcePage: 1, sourceRowIndex: 1, sourcePages: [1], sourceText: "source", rawText: "raw",
        amountKind: "COD", fieldConfidence: { identity: "high", customerName: "high", phone: "high", address: "high", codAmount: "high" },
      } }],
      reconciliation: { declaredCount: 1, declaredTotal: 1000, totalKind: "COD", extractedCount: 1, validatedCount: 1, extractedTotal: 1000 },
    };
    const apply = vi.fn();
    render(<ManifestReviewTable batchId="test" preview={structured} suggestions={[]} suggestionPending={false}
      suggestionError={false} onRetrySuggestions={vi.fn()} ignoredSuggestions={[]} onIgnoreSuggestion={vi.fn()}
      onApplyCandidate={vi.fn()} onApplySafe={vi.fn()} onCancel={vi.fn()} onApply={apply} />);
    expect(screen.queryByRole("textbox", { name: "manifestField_identity" })).not.toBeInTheDocument();
    const button = screen.getByRole("button", { name: "useEditableDraft" });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(apply).toHaveBeenCalledWith([expect.objectContaining({ orderId: "8" })]);
  });

  it("requires independent field review and explicit amount and total interpretation", () => {
    const apply = vi.fn();
    const structured: ManifestPreview = {
      ...preview,
      rows: [{ ...preview.rows[0]!, codAmount: "1000", evidence: {
        reference: "8", sourcePages: [1], sourceText: "source", rawText: "raw", amountKind: "UNSPECIFIED",
        fieldConfidence: { identity: "review", customerName: "high", phone: "missing", address: "review", codAmount: "review" },
      } }],
      reconciliation: { declaredCount: 1, declaredTotal: 1000, totalKind: "UNSPECIFIED", extractedCount: 1, validatedCount: 1, extractedTotal: 1000 },
    };
    render(<ManifestReviewTable batchId="test" preview={structured} suggestions={[]} suggestionPending={false}
      suggestionError={false} onRetrySuggestions={vi.fn()} ignoredSuggestions={[]} onIgnoreSuggestion={vi.fn()}
      onApplyCandidate={vi.fn()} onApplySafe={vi.fn()} onCancel={vi.fn()} onApply={apply} />);
    const button = screen.getByRole("button", { name: "useEditableDraft" });
    fireEvent.click(screen.getByRole("radio", { name: "manifestAmount_COD" }));
    fireEvent.click(screen.getByRole("radio", { name: "manifestTotal_COD" }));
    expect(button).toBeDisabled();
    for (const checkbox of screen.getAllByRole("checkbox", { name: "manifestFieldConfirmed" })) fireEvent.click(checkbox);
    expect(button).toBeEnabled();
    const address = screen.getByRole("textbox", { name: "manifestField_address" });
    fireEvent.change(address, { target: { value: "New address" } });
    expect(button).toBeDisabled();
    fireEvent.click(within(address.parentElement!).getByRole("checkbox"));
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(apply).toHaveBeenCalledWith([expect.objectContaining({
      address: "New address", evidence: expect.objectContaining({ amountInterpretation: "COD", reviewedFields: expect.arrayContaining(["identity", "phone", "address", "codAmount"]) }),
    })]);
  });
  it("blocks an incomplete total and requires text review before applying", () => {
    const apply = vi.fn();
    render(<ManifestReviewTable batchId="test" preview={preview} suggestions={[]} suggestionPending={false}
      suggestionError={false} onRetrySuggestions={vi.fn()} ignoredSuggestions={[]} onIgnoreSuggestion={vi.fn()}
      onApplyCandidate={vi.fn()} onApplySafe={vi.fn()} onCancel={vi.fn()} onApply={apply} />);
    const button = screen.getByRole("button", { name: "useEditableDraft" });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("codAmount"), { target: { value: "2000" } });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "manifestTextReviewed" }));
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(apply).toHaveBeenCalledWith([expect.objectContaining({ codAmount: "2000" })]);
  });
});
