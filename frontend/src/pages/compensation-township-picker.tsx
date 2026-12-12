import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { formCheck, formControl, formLabel } from "@/lib/form-control-styles";

type Township = { id: string; code: string; nameEn: string; nameMy: string | null };

export function CompensationTownshipPicker({ options, value, onChange, disabled }: {
  options: Township[];
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
}) {
  const { t, i18n } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [shortlist, setShortlist] = useState<string[]>(value ? [value] : []);
  const [draft, setDraft] = useState<string[]>([]);
  const [activeDraftId, setActiveDraftId] = useState(value);
  const [search, setSearch] = useState("");
  const [mobile, setMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);

  const name = (township: Township) => (i18n.language === "my" && township.nameMy) || township.nameEn;
  const selected = options.find(item => item.id === value);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const matches = options.filter(item => [item.code, item.nameEn, item.nameMy].some(part => part?.toLocaleLowerCase().includes(normalizedSearch)));
  const activeDraft = draft.includes(activeDraftId) ? activeDraftId : draft[0] ?? "";
  const closePicker = useCallback(() => {
    setOpen(false);
    if (dialogRef.current?.open) dialogRef.current.close();
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => {
    const onResize = () => setMobile(window.innerWidth < 640);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (mobile && open && dialog && !dialog.open) dialog.showModal();
    if ((!mobile || !open) && dialog?.open) dialog.close();
    if (open) requestAnimationFrame(() => searchRef.current?.focus());
  }, [mobile, open]);

  useEffect(() => {
    if (!value && shortlist.length) {
      setShortlist([]);
      setActiveDraftId("");
    } else if (value && !shortlist.includes(value)) {
      setShortlist([value]);
      setActiveDraftId(value);
    }
  }, [shortlist, value]);

  useEffect(() => {
    if (!open || mobile) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) closePicker();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [closePicker, mobile, open]);

  const beginSelection = () => {
    if (disabled) return;
    const initial = shortlist.length ? shortlist : value ? [value] : [];
    setDraft(initial);
    setActiveDraftId(initial.includes(value) ? value : initial[0] ?? "");
    setSearch("");
    setOpen(true);
  };
  const toggle = (id: string) => {
    const next = draft.includes(id) ? draft.filter(item => item !== id) : [...draft, id];
    if (!draft.includes(id) && !activeDraft) setActiveDraftId(id);
    if (draft.includes(id) && activeDraftId === id) setActiveDraftId(next[0] ?? "");
    setDraft(next);
  };
  const selectMatching = () => setDraft(current => [...new Set([...current, ...matches.map(item => item.id)])]);
  const apply = () => {
    const unique = [...new Set(draft)];
    const active = unique.includes(activeDraftId) ? activeDraftId : unique[0] ?? "";
    setShortlist(unique);
    setActiveDraftId(active);
    onChange(active);
    closePicker();
  };

  const selectionPanel = <>
    <div className="space-y-3 border-b border-[var(--color-border)] p-3 sm:p-4" style={mobile ? { paddingTop: "max(1rem, env(safe-area-inset-top))" } : undefined}>
      <div>
        <h2 id="comp-township-picker-title" className="text-sm font-semibold">{t("compSelectTownship")}</h2>
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">{t("compTownshipSelectionHint")}</p>
      </div>
      <input ref={searchRef} type="search" aria-label={t("compTownshipSearch")} placeholder={t("compTownshipSearch")} value={search}
        onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); if (event.key === "Escape") closePicker(); }}
        onChange={event => setSearch(event.target.value)} className={`${mobile ? formControl.touch : formControl.base} ${mobile ? "text-base" : ""}`} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("compTownshipSelected", { count: draft.length })}</p>
        <div className="flex gap-2">
          <Button type="button" size="compact" variant="outlined" disabled={!matches.length} onClick={selectMatching}>{t("compTownshipSelectResults")}</Button>
          <Button type="button" size="compact" variant="outlined" disabled={!draft.length} onClick={() => { setDraft([]); setActiveDraftId(""); }}>{t("clearAll")}</Button>
        </div>
      </div>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 sm:px-4">
      {draft.length > 0 && <section className="border-b border-[var(--color-border)] py-3" aria-label={t("compTownshipForRule")}>
        <p className="mb-2 text-xs font-semibold text-[var(--color-text-secondary)]">{t("compTownshipForRule")}</p>
        <div className="max-h-32 space-y-1 overflow-y-auto">
          {draft.map(id => options.find(item => item.id === id)).filter((item): item is Township => Boolean(item)).map(item => <div key={item.id} className="flex min-h-10 items-center gap-2 rounded-lg px-2 hover:bg-[var(--color-surface-raised)]">
            <input type="radio" name="compensation-active-township" className={formCheck} checked={activeDraft === item.id} onChange={() => setActiveDraftId(item.id)} aria-label={name(item)} />
            <span className="min-w-0 flex-1 truncate text-sm">{name(item)}</span>
            <button type="button" className="grid size-11 shrink-0 place-items-center rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-raised)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]"
              onClick={() => toggle(item.id)} aria-label={t("compTownshipRemove", { name: name(item) })}>×</button>
          </div>)}
        </div>
      </section>}
      {!matches.length ? <p className="py-5 text-sm text-[var(--color-text-muted)]">{t("compTownshipNoResults")}</p> : <div role="group" aria-label={t("compTownshipSearch")}>
        {matches.map(item => <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-[var(--color-border)] py-2 text-sm hover:bg-[var(--color-surface-raised)]">
          <input type="checkbox" checked={draft.includes(item.id)} onChange={() => toggle(item.id)} className={formCheck} />
          <span>{name(item)}</span>
        </label>)}
      </div>}
    </div>
    <footer className="flex shrink-0 justify-end gap-2 border-t border-[var(--color-border)] p-3 sm:p-4" style={mobile ? { paddingBottom: "max(1rem, env(safe-area-inset-bottom))" } : undefined}>
      <Button type="button" size="large" variant="outlined" onClick={closePicker}>{t("cancel")}</Button>
      <Button type="button" size="large" variant="primary" disabled={!activeDraft} onClick={apply}>{t("compTownshipApply")}</Button>
    </footer>
  </>;

  return <div ref={rootRef} className="relative min-w-0">
    <label className={formLabel.standard}>
      {t("township")}
      <Button ref={triggerRef} type="button" variant="outlined" size="large" className="mt-1 w-full justify-between text-left font-medium" disabled={disabled}
        aria-haspopup="dialog" aria-expanded={open} aria-label={selected ? `${t("township")}: ${name(selected)}${!disabled && shortlist.length > 1 ? `, ${t("compTownshipSelected", { count: shortlist.length })}` : ""}` : t("compSelectTownship")}
        onClick={() => open ? closePicker() : beginSelection()}>
        <span className="min-w-0 truncate">{selected ? name(selected) : t("compSelectTownship")}</span>
        <span className="shrink-0 text-xs text-[var(--color-text-muted)]">{!disabled && shortlist.length > 1 ? t("compTownshipSelected", { count: shortlist.length }) : "⌄"}</span>
      </Button>
    </label>
    {!mobile && open && <div role="dialog" aria-labelledby="comp-township-picker-title" onKeyDown={event => { if (event.key === "Escape") closePicker(); }}
      className="absolute left-0 top-full z-40 mt-2 flex max-h-[min(34rem,70dvh)] w-[min(34rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xl">
      {selectionPanel}
    </div>}
    {mobile && <dialog ref={dialogRef} aria-labelledby="comp-township-picker-title" onCancel={event => { event.preventDefault(); closePicker(); }}
      onClose={() => setOpen(false)} onClick={event => { if (event.target === event.currentTarget) closePicker(); }}
      className="m-0 flex h-[100dvh] max-h-[100dvh] w-full max-w-full flex-col overflow-hidden bg-[var(--color-surface)] p-0 text-[var(--color-text-primary)] backdrop:bg-black/55">
      {selectionPanel}
    </dialog>}
  </div>;
}
