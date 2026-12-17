import { CircleAlert, LoaderCircle, SearchX, ShieldAlert } from "lucide-react";
import { Button } from "./button";
import { Card } from "./card";

export function LoadingState({ label, description }: { label: string; description?: string }) {
  return <div role="status" aria-live="polite" className="flex items-center gap-[var(--space-3)] py-[var(--space-4)] text-[length:var(--type-sm)] text-[var(--color-text-secondary)]">
    <LoaderCircle aria-hidden="true" className="shrink-0 animate-spin text-[var(--color-brand-strong)]" size={18} />
    <span><span className="block font-semibold text-[var(--color-text-primary)]">{label}</span>{description && <span className="mt-[var(--space-1)] block text-[length:var(--type-xs)] text-[var(--color-text-muted)]">{description}</span>}</span>
  </div>;
}

export function EmptyState({ title, description, actionLabel, onAction }: { title: string; description: string; actionLabel?: string; onAction?: () => void }) {
  return <Card className="text-center">
    <SearchX aria-hidden="true" className="mx-auto text-[var(--color-text-muted)]" size={22} />
    <h3 className="mt-[var(--space-3)] text-[length:var(--type-md)] font-bold">{title}</h3>
    <p className="mt-[var(--space-1)] text-[length:var(--type-sm)] text-[var(--color-text-secondary)]">{description}</p>
    {actionLabel && onAction && <Button type="button" variant="outlined" size="compact" className="mt-[var(--space-4)]" onClick={onAction}>{actionLabel}</Button>}
  </Card>;
}

export function ErrorState({ title, description, actionLabel, onAction }: { title: string; description: string; actionLabel?: string; onAction?: () => void }) {
  return <Card role="alert" className="border-[color-mix(in_srgb,var(--color-danger)_30%,var(--color-border))]">
    <div className="flex items-start gap-[var(--space-3)]"><CircleAlert aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--color-danger)]" size={19} /><div className="min-w-0"><h3 className="font-bold text-[var(--color-danger)]">{title}</h3><p className="mt-[var(--space-1)] text-[length:var(--type-sm)] text-[var(--color-text-secondary)]">{description}</p>{actionLabel && onAction && <Button type="button" variant="danger" size="compact" className="mt-[var(--space-3)]" onClick={onAction}>{actionLabel}</Button>}</div></div>
  </Card>;
}

export function UnavailableState({ title, description }: { title: string; description: string }) {
  return <Card><div className="flex items-start gap-[var(--space-3)]"><ShieldAlert aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--color-text-muted)]" size={19} /><div><h3 className="font-bold">{title}</h3><p className="mt-[var(--space-1)] text-[length:var(--type-sm)] text-[var(--color-text-secondary)]">{description}</p></div></div></Card>;
}
