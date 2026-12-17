import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Layers, Package, Search, X } from "lucide-react";
import { useAuth } from "@/app/auth";
import { api } from "@/lib/api";
import { allAuthorizedDestinations } from "@/lib/navigation";
import { ModalPortal } from "./modal-portal";

type ParcelResult = { trackingNumber: string; orderId?: string | null; customerName?: string | null; township?: string | null; status: string };
type BatchResult = { id: string; label: string; shop: { name: string } };
type Result = { kind: "page" | "parcel" | "batch"; label: string; detail: string; href: string; parcel?: ParcelResult };

export function GlobalSearch() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const query = debounced.trim();
  const searchable = query.length >= 2;
  const canSearchBatches = Boolean(user && ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE", "DISPATCHER"].includes(user.role));

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(value => !value);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(search), 250);
    return () => window.clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    if (!open) {
      setSearch(""); setDebounced(""); setActiveIndex(0);
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        requestAnimationFrame(() => triggerRef.current?.focus());
      }
      return;
    }
    wasOpenRef.current = true;
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>("input:not(:disabled), button:not(:disabled), a[href]");
      if (!focusable?.length) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  const parcels = useQuery({
    queryKey: ["global-search-parcels", query],
    enabled: open && searchable,
    queryFn: () => api<ParcelResult[]>(`/parcels?q=${encodeURIComponent(query)}&page=1&pageSize=5`).then(response => response.data),
  });
  const batches = useQuery({
    queryKey: ["global-search-batches", query],
    enabled: open && searchable && canSearchBatches,
    queryFn: () => api<BatchResult[]>(`/operations/batches?search=${encodeURIComponent(query)}&page=1&pageSize=5`).then(response => response.data),
  });

  const results = useMemo<Result[]>(() => {
    const normalized = search.trim().toLocaleLowerCase();
    const pages: Result[] = allAuthorizedDestinations(user?.role)
      .filter(destination => destination.showInNavigation !== false && t(destination.labelKey).toLocaleLowerCase().includes(normalized))
      .slice(0, 6)
      .map(destination => ({ kind: "page", label: t(destination.labelKey), detail: t(destination.path === "/" ? "navHome" : destination.path.startsWith("/finance") ? "navFinance" : destination.path.startsWith("/settings") ? "navSettings" : "navWork"), href: `${destination.path}${destination.search ?? ""}${destination.hash ?? ""}` }));
    const parcelResults: Result[] = (parcels.data ?? []).map(parcel => ({ kind: "parcel", label: parcel.trackingNumber, detail: "", parcel, href: `/operations/dispatch?q=${encodeURIComponent(parcel.trackingNumber)}` }));
    const batchResults: Result[] = (batches.data ?? []).map(batch => ({ kind: "batch", label: batch.label, detail: batch.shop.name, href: `/batches/${encodeURIComponent(batch.id)}` }));
    return [...pages, ...parcelResults, ...batchResults];
  }, [search, user?.role, t, parcels.data, batches.data]);

  const select = (result: Result) => { setOpen(false); navigate(result.href); };
  const shortcutLabel = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K";
  const onDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!results.length) return;
    if (event.key === "ArrowDown") { event.preventDefault(); setActiveIndex(index => (index + 1) % results.length); }
    if (event.key === "ArrowUp") { event.preventDefault(); setActiveIndex(index => (index - 1 + results.length) % results.length); }
    if (event.key === "Enter") { event.preventDefault(); select(results[activeIndex] ?? results[0]!); }
  };

  return <>
    <button ref={triggerRef} type="button" aria-label={t("globalSearchOpen")} onClick={() => setOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-[var(--color-text-secondary)] outline-none hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] sm:px-3">
      <Search aria-hidden="true" size={16}/><span className="hidden text-xs font-medium sm:inline">{t("globalSearch")}</span><kbd className="hidden rounded-md bg-[var(--color-surface-raised)] px-1.5 py-0.5 text-[10px] font-semibold sm:inline">{shortcutLabel}</kbd>
    </button>
    {open && <ModalPortal><div className="fixed inset-0 z-[90] flex items-start justify-center bg-black/40 p-0 pt-[max(0px,env(safe-area-inset-top))] sm:p-6 sm:pt-[max(3rem,env(safe-area-inset-top))]" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={t("globalSearch")} onKeyDown={onDialogKeyDown} className="flex h-[calc(100dvh-env(safe-area-inset-top))] w-full flex-col overflow-hidden bg-[var(--color-surface)] shadow-2xl sm:h-auto sm:max-h-[min(80dvh,46rem)] sm:max-w-2xl sm:rounded-2xl sm:border sm:border-[var(--color-border)]">
        <div className="flex shrink-0 items-center gap-3 border-b border-[var(--color-border)] px-4 py-3">
          <Search aria-hidden="true" size={19} className="text-[var(--color-text-muted)]"/>
          <input ref={inputRef} type="search" value={search} onChange={event => { setSearch(event.target.value); setActiveIndex(0); }} placeholder={t("globalSearchPlaceholder")} aria-label={t("globalSearchPlaceholder")} className="min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[var(--color-text-muted)]" />
          <button type="button" aria-label={t("globalSearchClose")} onClick={() => setOpen(false)} className="grid size-10 shrink-0 place-items-center rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"><X aria-hidden="true" size={18}/></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2" aria-live="polite">
          {!searchable ? <p className="px-3 py-8 text-center text-sm text-[var(--color-text-muted)]">{t("globalSearchHint")}</p> : parcels.isError || (canSearchBatches && batches.isError) ? <p role="alert" className="px-3 py-8 text-center text-sm text-[var(--color-danger)]">{t("globalSearchError")}</p> : parcels.isFetching || (canSearchBatches && batches.isFetching) ? <p role="status" className="px-3 py-8 text-center text-sm text-[var(--color-text-muted)]">{t("loading")}</p> : results.length ? <ul className="space-y-0.5">{results.map((result, index) => {
            const Icon = result.kind === "page" ? Search : result.kind === "parcel" ? Package : Layers;
            return <li key={`${result.kind}-${result.href}`}><button type="button" onMouseEnter={() => setActiveIndex(index)} onClick={() => select(result)} className={`flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] ${activeIndex === index ? "bg-[var(--color-brand-subtle)]" : "hover:bg-[var(--color-surface-raised)]"}`}><Icon aria-hidden="true" size={17} className="shrink-0 text-[var(--color-brand-strong)]"/>{result.kind === "parcel" && result.parcel ? <span className="min-w-0 flex-1"><span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><span className="truncate font-mono text-sm font-bold text-[var(--color-brand-strong)]">{result.parcel.trackingNumber}</span><span className="rounded-full bg-[var(--color-surface-raised)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-text-secondary)]">{t(`parcelStatus_${result.parcel.status}`, { defaultValue: result.parcel.status.replaceAll("_", " ") })}</span></span><span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"><span className="text-[var(--color-text-secondary)]"><span className="text-[var(--color-text-muted)]">{t("orderId")}:</span> <span className="font-semibold text-[var(--color-text-primary)]">{result.parcel.orderId?.trim() || "—"}</span></span>{result.parcel.customerName?.trim() && <span className="truncate text-[var(--color-text-secondary)]"><span className="text-[var(--color-text-muted)]">{t("customer")}:</span> {result.parcel.customerName.trim()}</span>}{result.parcel.township?.trim() && <span className="truncate text-[var(--color-text-muted)]">{result.parcel.township.trim()}</span>}</span></span> : <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[var(--color-text-primary)]">{result.label}</span><span className="block truncate text-xs text-[var(--color-text-muted)]">{result.detail}</span></span>}<span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">{t(`globalSearchType_${result.kind}`)}</span></button></li>;
          })}</ul> : <p className="px-3 py-8 text-center text-sm text-[var(--color-text-muted)]">{t("globalSearchEmpty")}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-t border-[var(--color-border)] px-4 py-2 text-[11px] text-[var(--color-text-muted)]"><span>{t(canSearchBatches ? "globalSearchSupportedTypes" : "globalSearchPagesParcels")}</span><span>{t("globalSearchKeyboardHelp")}</span></div>
      </div>
    </div></ModalPortal>}
  </>;
}
