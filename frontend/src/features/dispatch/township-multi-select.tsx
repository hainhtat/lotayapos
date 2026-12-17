import { ChevronDown, Search, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export type TownshipFilterOption = { id: string; label: string; searchText?: string };

type PopoverPosition = { top: number; left: number; width: number; maxHeight: number };

const VIEWPORT_GUTTER = 8;
const POPOVER_GAP = 8;
const POPOVER_MIN_WIDTH = 256;
const POPOVER_MAX_HEIGHT = 304;
const POPOVER_ESTIMATED_HEIGHT = 240;

function getPopoverPosition(anchor: DOMRect, viewportWidth: number, viewportHeight: number, popoverHeight = POPOVER_ESTIMATED_HEIGHT): PopoverPosition {
  const availableWidth = Math.max(0, viewportWidth - VIEWPORT_GUTTER * 2);
  const width = Math.min(availableWidth, Math.max(anchor.width, POPOVER_MIN_WIDTH));
  const left = Math.min(
    Math.max(VIEWPORT_GUTTER, anchor.left),
    Math.max(VIEWPORT_GUTTER, viewportWidth - VIEWPORT_GUTTER - width),
  );
  const below = Math.max(0, viewportHeight - anchor.bottom - POPOVER_GAP - VIEWPORT_GUTTER);
  const above = Math.max(0, anchor.top - POPOVER_GAP - VIEWPORT_GUTTER);
  const openAbove = below < Math.min(popoverHeight, 240) && above > below;
  const availableHeight = openAbove ? above : below;
  const maxHeight = Math.max(120, Math.min(POPOVER_MAX_HEIGHT, availableHeight));
  const height = Math.min(popoverHeight, maxHeight);
  const top = openAbove
    ? Math.max(VIEWPORT_GUTTER, anchor.top - POPOVER_GAP - height)
    : Math.min(viewportHeight - VIEWPORT_GUTTER - height, anchor.bottom + POPOVER_GAP);
  return { top, left, width, maxHeight };
}

export function TownshipMultiSelect({
  id,
  label,
  options,
  selectedIds,
  onChange,
  loading = false,
  error = false,
  onRetry,
  strings,
  className = "",
}: {
  id: string;
  label: string;
  options: TownshipFilterOption[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  strings: {
    search: string;
    selectAll: string;
    clearAll: string;
    selectedCount: (count: number) => string;
    loading: string;
    loadError: string;
    noTownships: string;
    noMatches: string;
    retry: string;
    remove: (label: string) => string;
  };
  className?: string;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLFieldSetElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [popoverPosition, setPopoverPosition] = useState<PopoverPosition | null>(null);
  const needle = search.trim().toLocaleLowerCase();
  const filteredOptions = useMemo(() => options.filter((option) =>
    !needle || `${option.label} ${option.searchText ?? ""}`.toLocaleLowerCase().includes(needle),
  ), [needle, options]);
  const selectedOptions = selectedIds.map((selectedId) => ({
    id: selectedId,
    label: options.find((option) => option.id === selectedId)?.label ?? selectedId,
  }));
  const allFilteredSelected = filteredOptions.length > 0 && filteredOptions.every((option) => selectedIds.includes(option.id));

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!rootRef.current?.contains(event.target) && !popoverRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    searchRef.current?.focus();
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setPopoverPosition(null);
      return;
    }

    const updatePosition = () => {
      const anchor = triggerRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const popoverHeight = popoverRef.current?.scrollHeight || POPOVER_ESTIMATED_HEIGHT;
      const viewport = window.visualViewport;
      const viewportWidth = viewport?.width || document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = viewport?.height || document.documentElement.clientHeight || window.innerHeight;
      setPopoverPosition(getPopoverPosition(anchor, viewportWidth, viewportHeight, popoverHeight));
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    window.visualViewport?.addEventListener("resize", updatePosition);
    window.visualViewport?.addEventListener("scroll", updatePosition);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      window.visualViewport?.removeEventListener("resize", updatePosition);
      window.visualViewport?.removeEventListener("scroll", updatePosition);
    };
  }, [open, filteredOptions.length, loading, error]);

  const toggle = (townshipId: string) => {
    onChange(selectedIds.includes(townshipId)
      ? selectedIds.filter((selectedId) => selectedId !== townshipId)
      : [...selectedIds, townshipId]);
  };

  return <fieldset ref={rootRef} className={`relative min-w-0 ${className}`} onKeyDown={(event) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  }}>
    <legend className="text-xs font-semibold text-[var(--color-text-secondary)]">{label}</legend>
    <Button ref={triggerRef} type="button" variant="outlined" size="compact" aria-label={`${label}, ${strings.selectedCount(selectedIds.length)}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={`${id}-popover`} onClick={() => setOpen((value) => !value)} className="mt-1 w-full justify-between gap-2 text-left">
      <span className="min-w-0 truncate">{selectedIds.length ? strings.selectedCount(selectedIds.length) : label}</span>
      <ChevronDown aria-hidden="true" size={16} className={`shrink-0 text-[var(--color-text-muted)] transition-transform duration-[var(--motion-duration-quick)] ease-[var(--motion-easing-standard)] motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
    </Button>
    {selectedOptions.length > 0 && <div className="mt-2 flex max-h-20 flex-wrap gap-1.5 overflow-y-auto" aria-label={label}>
      {selectedOptions.map((option) => <span key={option.id} className="inline-flex max-w-full items-center gap-1 rounded-md bg-[var(--color-brand-subtle)] py-0.5 pl-2 pr-1 text-xs font-medium text-[var(--color-brand-strong)]">
        <span className="max-w-48 truncate" title={option.label}>{option.label}</span>
        <Button type="button" variant="icon" size="compactIcon" aria-label={strings.remove(option.label)} onClick={() => toggle(option.id)} className="shrink-0 rounded-md lg:!size-7 lg:!min-h-7"><X aria-hidden="true" size={14} /></Button>
      </span>)}
    </div>}
    {open && createPortal(<div
      id={`${id}-popover`}
      ref={popoverRef}
      role="dialog"
      aria-label={label}
      style={popoverPosition ? {
        position: "fixed",
        top: popoverPosition.top,
        left: popoverPosition.left,
        width: popoverPosition.width,
        maxHeight: popoverPosition.maxHeight,
        visibility: "visible",
      } : { position: "fixed", left: 0, top: 0, width: POPOVER_MIN_WIDTH, visibility: "hidden" }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          setOpen(false);
          triggerRef.current?.focus();
        } else if (event.key === "ArrowDown" && event.target === searchRef.current) {
          event.preventDefault();
          popoverRef.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const checkboxes = Array.from(popoverRef.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? []);
          const currentIndex = checkboxes.indexOf(event.target as HTMLInputElement);
          if (currentIndex >= 0 && checkboxes.length) {
            event.preventDefault();
            const offset = event.key === "ArrowDown" ? 1 : -1;
            checkboxes[(currentIndex + offset + checkboxes.length) % checkboxes.length]?.focus();
          }
        }
      }}
      className="z-[120] flex flex-col overflow-hidden rounded-[var(--radius-large)] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-[var(--shadow-popover)] motion-safe:animate-[data-in_var(--motion-duration-quick)_var(--motion-easing-standard)_both] motion-reduce:animate-none"
    >
      <div className="relative">
        <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
        <input
          id={id}
          ref={searchRef}
          type="search"
          autoComplete="off"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={strings.search}
          aria-label={`${label}: ${strings.search}`}
          aria-describedby={`${id}-selection-count`}
          className="min-h-9 w-full rounded-[var(--radius-medium)] border border-[var(--color-border)] bg-[var(--color-surface)] py-1.5 pl-9 pr-3 text-[13px] text-[var(--color-text-primary)] outline-none placeholder:text-[var(--color-text-muted)] focus-visible:border-[var(--color-focus)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]/20"
        />
      </div>
      <div className="mt-1.5 shrink-0 border-b border-[var(--color-border)]/70 pb-2">
        <span id={`${id}-selection-count`} aria-live="polite" className="block truncate text-xs font-medium text-[var(--color-text-secondary)]">
          {strings.selectedCount(selectedIds.length)}
        </span>
        <div className="mt-1 flex min-w-0 gap-1">
          <Button type="button" variant="ghost" size="compact" disabled={filteredOptions.length === 0 || allFilteredSelected} onClick={() => onChange([...new Set([...selectedIds, ...filteredOptions.map((option) => option.id)])])} className="!min-h-7 min-w-0 flex-1 whitespace-nowrap px-1.5 text-[11px]">
            {strings.selectAll}
          </Button>
          <Button type="button" variant="ghost" size="compact" disabled={selectedIds.length === 0} onClick={() => onChange([])} className="!min-h-7 min-w-0 flex-1 whitespace-nowrap px-1.5 text-[11px]">
            {strings.clearAll}
          </Button>
        </div>
      </div>

      <div role="group" aria-label={label} className="mt-2 min-h-0 max-h-[8.5rem] flex-1 overflow-y-auto overscroll-contain rounded-md border border-[var(--color-border)]/70 bg-[var(--color-surface-raised)] p-1">
        {loading ? <p role="status" className="px-2 py-3 text-xs text-[var(--color-text-secondary)]">{strings.loading}</p>
          : error ? <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-2 text-xs text-[var(--color-danger)]"><span role="alert">{strings.loadError}</span>{onRetry && <Button type="button" variant="ghost" size="compact" onClick={onRetry}>{strings.retry}</Button>}</div>
          : options.length === 0 ? <p className="px-2 py-3 text-xs text-[var(--color-text-secondary)]">{strings.noTownships}</p>
          : filteredOptions.length === 0 ? <p className="px-2 py-3 text-xs text-[var(--color-text-secondary)]">{strings.noMatches}</p>
          : filteredOptions.map((option) => <label key={option.id} className="flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] leading-5 text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] focus-within:bg-[var(--color-surface)]">
            <input type="checkbox" checked={selectedIds.includes(option.id)} onChange={() => toggle(option.id)} className="size-4 shrink-0 accent-[var(--color-brand-strong)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]" />
            <span className="min-w-0 truncate" title={option.label}>{option.label}</span>
          </label>)}
      </div>
    </div>, rootRef.current?.closest("dialog") ?? document.body)}
  </fieldset>;
}
