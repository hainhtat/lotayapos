import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "./button";
import { cn } from "./cn";
import { ModalPortal } from "@/components/modal-portal";

export interface OverlaySurfaceProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  closeLabel?: string;
  children: ReactNode;
  className?: string;
}

const focusableSelector = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

function overlayMotionMs() {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--motion-duration-enter").trim();
  const amount = Number.parseFloat(value);
  return Number.isFinite(amount) ? (value.endsWith("ms") ? amount : amount * 1000) : 0;
}

function OverlaySurface({ open, onOpenChange, title, closeLabel = "Close", children, className, variant }: OverlaySurfaceProps & { variant: "dialog" | "drawer" }) {
  const titleId = useId();
  const surfaceRef = useRef<HTMLElement>(null);
  const onChangeRef = useRef(onOpenChange);
  onChangeRef.current = onOpenChange;
  const [mounted, setMounted] = useState(open);
  const [entered, setEntered] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = requestAnimationFrame(() => setEntered(true));
      return () => cancelAnimationFrame(frame);
    }
    setEntered(false);
    const timeout = window.setTimeout(() => setMounted(false), overlayMotionMs() + 30);
    return () => window.clearTimeout(timeout);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const surface = surfaceRef.current;
    const focusables = () => Array.from(surface?.querySelectorAll<HTMLElement>(focusableSelector) ?? []);
    const initial = surface?.querySelector<HTMLElement>("[autofocus]") ?? focusables()[0] ?? surface;
    initial?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onChangeRef.current(false);
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (!items.length) {
        event.preventDefault();
        surface?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === surface)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === surface)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [open]);

  if (!open && !mounted) return null;

  const closeOnBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onOpenChange(false);
  };
  const surfaceClass = variant === "dialog"
    ? "my-auto w-full max-w-lg rounded-[var(--radius-extra-large)] border border-[var(--color-border)] bg-[var(--color-surface)] p-[var(--space-5)] shadow-[var(--shadow-dialog)] sm:p-[var(--space-6)]"
    : "absolute inset-x-0 bottom-0 max-h-[min(88dvh,calc(100dvh-env(safe-area-inset-top)-1rem))] w-full overflow-y-auto rounded-t-[var(--radius-extra-large)] border border-[var(--color-border)] bg-[var(--color-surface)] p-[var(--space-5)] pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-dialog)] md:inset-y-0 md:left-auto md:right-0 md:top-0 md:max-h-none md:w-[min(26rem,92vw)] md:rounded-none md:rounded-l-[var(--radius-extra-large)] md:border-y-0 md:border-r-0 md:border-l md:pb-[var(--space-5)]";
  const backdropClass = variant === "dialog"
    ? "fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-950/45 p-4"
    : "fixed inset-0 z-[100] flex items-end bg-slate-950/45 md:block";

  const backdropMotion = `transition-opacity duration-[var(--motion-duration-enter)] ease-[var(--motion-easing-standard)] ${entered ? "opacity-100" : "opacity-0"}`;
  const surfaceMotion = variant === "dialog"
    ? `transition-[opacity,transform] duration-[var(--motion-duration-enter)] ease-[var(--motion-easing-standard)] ${entered ? "translate-y-0 scale-100 opacity-100" : "translate-y-1 scale-[.99] opacity-0"}`
    : `transition-[opacity,transform] duration-[var(--motion-duration-enter)] ease-[var(--motion-easing-standard)] ${entered ? "translate-y-0 translate-x-0 opacity-100" : "translate-y-3 translate-x-0 opacity-0 md:translate-x-3 md:translate-y-0"}`;

  return <ModalPortal><div data-state={entered ? "open" : "closed"} aria-hidden={!open} inert={!open} className={cn(backdropClass, backdropMotion, !open && "pointer-events-none")} onClick={closeOnBackdrop}>
    <section ref={surfaceRef} role="dialog" aria-modal={open || undefined} aria-labelledby={titleId} tabIndex={-1} className={cn(surfaceClass, surfaceMotion, className)}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="min-w-0 flex-1 text-base font-bold text-[var(--color-text-primary)]">{title}</h2>
        <Button type="button" variant="icon" size="icon" aria-label={closeLabel} onClick={() => onOpenChange(false)}><X aria-hidden="true" /></Button>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  </div></ModalPortal>;
}

/** Modal surface with Escape/backdrop close and contained, restored keyboard focus. */
export function Dialog(props: OverlaySurfaceProps) {
  return <OverlaySurface {...props} variant="dialog" />;
}

/** Responsive drawer: bottom sheet on small screens, right-side panel on desktop. */
export function Drawer(props: OverlaySurfaceProps) {
  return <OverlaySurface {...props} variant="drawer" />;
}
