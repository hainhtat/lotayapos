import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./button";

export function Pagination({ page, pageCount, onPageChange, label = "Pagination", previousLabel = "Previous page", nextLabel = "Next page" }: { page: number; pageCount: number; onPageChange: (page: number) => void; label?: string; previousLabel?: string; nextLabel?: string }) {
  const safePage = Math.max(1, Math.min(page, Math.max(1, pageCount)));
  return <nav aria-label={label} className="flex items-center justify-between gap-3">
    <span className="text-[length:var(--type-xs)] text-[var(--color-text-muted)]">Page {safePage} of {Math.max(1, pageCount)}</span>
    <div className="flex items-center gap-1">
      <Button type="button" variant="outlined" size="compactIcon" aria-label={previousLabel} disabled={safePage <= 1} onClick={() => onPageChange(safePage - 1)}><ChevronLeft aria-hidden="true" size={15} /></Button>
      <span aria-current="page" className="grid size-8 place-items-center rounded-md bg-[var(--color-brand-strong)] text-[length:var(--type-xs)] font-semibold text-white">{safePage}</span>
      <Button type="button" variant="outlined" size="compactIcon" aria-label={nextLabel} disabled={safePage >= pageCount} onClick={() => onPageChange(safePage + 1)}><ChevronRight aria-hidden="true" size={15} /></Button>
    </div>
  </nav>;
}
