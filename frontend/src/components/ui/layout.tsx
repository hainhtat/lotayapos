import type { HTMLAttributes, ReactNode } from "react";
import { Badge, type BadgeVariant } from "./badge";
import { Card } from "./card";
import { cn } from "./cn";

export function PageContainer({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mx-auto w-full max-w-[1440px] space-y-[var(--space-8)] px-[var(--space-4)] py-[var(--space-6)] sm:px-[var(--space-6)] xl:px-[var(--space-8)]", className)} {...props} />;
}

export function PageHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return <header className={cn("flex flex-wrap items-start justify-between gap-[var(--space-4)]", className)}>
    <div className="min-w-0"><h1 className="text-[length:var(--type-3xl)] font-bold leading-[var(--line-height-tight)] tracking-tight text-[var(--color-text-primary)]">{title}</h1>{description && <p className="mt-[var(--space-2)] max-w-3xl text-[length:var(--type-sm)] leading-[var(--line-height-normal)] text-[var(--color-text-secondary)]">{description}</p>}</div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-[var(--space-2)]">{actions}</div>}
  </header>;
}

export function Section({ id, title, description, children, className }: { id: string; title: ReactNode; description?: ReactNode; children: ReactNode; className?: string }) {
  return <section aria-labelledby={`${id}-title`} className={cn("space-y-[var(--space-3)]", className)}>
    <div><h2 id={`${id}-title`} className="text-[length:var(--type-lg)] font-bold leading-[var(--line-height-tight)] tracking-tight text-[var(--color-text-primary)]">{title}</h2>{description && <p className="mt-[var(--space-1)] text-[length:var(--type-sm)] leading-[var(--line-height-normal)] text-[var(--color-text-secondary)]">{description}</p>}</div>
    {children}
  </section>;
}

export function Stack({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-[var(--space-4)]", className)} {...props} />;
}

export function Grid({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("grid gap-[var(--space-4)]", className)} {...props} />;
}

export function Divider({ className, ...props }: HTMLAttributes<HTMLHRElement>) {
  return <hr className={cn("border-0 border-t border-[var(--color-border)]", className)} {...props} />;
}

export function MetricCard({ label, value, detail, tone = "brand", icon, className }: { label: ReactNode; value: ReactNode; detail?: ReactNode; tone?: Extract<BadgeVariant, "brand" | "information" | "success" | "warning" | "danger">; icon?: ReactNode; className?: string }) {
  return <Card className={cn("p-[var(--space-4)] sm:p-[var(--space-5)]", className)}>
    <div className="flex items-start justify-between gap-[var(--space-3)]"><div><p className="text-[length:var(--type-xs)] font-semibold text-[var(--color-text-secondary)]">{label}</p><p className="mt-[var(--space-2)] text-[length:var(--type-2xl)] font-bold leading-[var(--line-height-tight)] tabular-nums tracking-tight">{value}</p>{detail && <p className="mt-[var(--space-2)] text-[length:var(--type-xs)] text-[var(--color-text-muted)]">{detail}</p>}</div>{icon && <span aria-hidden="true" className="text-[var(--color-brand-strong)]">{icon}</span>}</div>
    <Badge variant={tone} className="mt-[var(--space-3)]">{tone}</Badge>
  </Card>;
}
