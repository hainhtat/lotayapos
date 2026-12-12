import type { ReactNode } from "react";
import { cn } from "./cn";

export interface DataTableColumn<Row> {
  id: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  align?: "left" | "center" | "right";
  className?: string;
}

export function DataTable<Row>({ rows, columns, getRowKey, label, className, stickyFirstColumn = false }: { rows: Row[]; columns: DataTableColumn<Row>[]; getRowKey: (row: Row) => string; label: string; className?: string; stickyFirstColumn?: boolean }) {
  return <div className="min-w-0 touch-pan-x overflow-x-auto overscroll-x-contain">
    <table aria-label={label} className={cn("w-full border-collapse text-left text-[length:var(--type-xs)]", className)}>
      <thead className="bg-[var(--color-surface-raised)] text-[length:var(--type-xs)] uppercase tracking-wide text-[var(--color-text-muted)]">
        <tr>{columns.map((column, index) => <th key={column.id} scope="col" className={cn("h-9 px-3 font-semibold", column.align === "right" && "text-right", column.align === "center" && "text-center", stickyFirstColumn && index === 0 && "sticky left-0 z-10 bg-[var(--color-surface-raised)]", column.className)}>{column.header}</th>)}</tr>
      </thead>
      <tbody>{rows.map((row) => <tr key={getRowKey(row)} className="group border-t border-[var(--color-border)] transition-colors hover:bg-[var(--color-surface-raised)]">
        {columns.map((column, index) => {
          const content = column.cell(row);
          const cellClass = cn("h-11 px-3", column.align === "right" && "text-right tabular-nums", column.align === "center" && "text-center", stickyFirstColumn && index === 0 && "sticky left-0 z-[1] bg-[var(--color-surface)] group-hover:bg-[var(--color-surface-raised)]", column.className);
          return index === 0
            ? <th key={column.id} scope="row" className={cn(cellClass, "text-left font-medium")}>{content}</th>
            : <td key={column.id} className={cellClass}>{content}</td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}
