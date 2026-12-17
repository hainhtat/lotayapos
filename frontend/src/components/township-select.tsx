import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Township } from "../features/batches/detail/batch-detail-types";

const normalize = (text: string) => text.normalize("NFC").toLocaleLowerCase().trim();

export function TownshipSelect({ options, value, onChange, disabled = false, label }: {
  options: Township[]; value: string; onChange: (id: string) => void; disabled?: boolean; label: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(0);
  const selected = options.find(option => option.id === value);
  const name = (item: Township) => [item.nameMy, item.nameEn].filter(Boolean).join(" · ");
  const context = (item: Township) => [item.district?.nameMy, item.district?.nameEn, item.district?.regionState?.nameMy, item.district?.regionState?.nameEn].filter(Boolean).join(" · ");
  const matches = useMemo(() => {
    const query = normalize(search);
    const rank = (item: Township) => {
      const names = [item.nameEn, item.nameMy].filter((name): name is string => !!name).map(normalize);
      if (names.includes(query)) return 0;
      if (names.some(name => name.startsWith(query))) return 1;
      return 2;
    };
    const filtered = options.filter(item => !query || normalize([item.nameEn, item.nameMy, item.code, item.district?.nameEn, item.district?.nameMy, item.district?.regionState?.nameEn, item.district?.regionState?.nameMy].filter(Boolean).join(" ")).includes(query));
    return query ? filtered.sort((a, b) => rank(a) - rank(b)) : filtered;
  }, [options, search]);
  useEffect(() => {
    if (open) document.getElementById(`${id}-option-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [active, id, open]);
  const choose = (item: Township) => { onChange(item.id); setOpen(false); setSearch(""); setActive(0); };
  return <div className="relative mt-1 min-w-0">
    <input id={id} role="combobox" aria-label={label} aria-expanded={open} aria-controls={`${id}-options`} aria-autocomplete="list"
      aria-activedescendant={open && matches[active] ? `${id}-option-${active}` : undefined}
      disabled={disabled} autoComplete="off" value={open ? search : selected ? name(selected) : ""}
      placeholder={label} className="block min-h-10 w-full min-w-0 rounded-lg border bg-transparent py-2 pl-3 pr-14 text-sm focus-visible:outline-2 focus-visible:outline-[#0098FF]"
      onFocus={() => { setOpen(true); setSearch(""); setActive(0); }}
      onClick={() => { if (!open) { setOpen(true); setSearch(""); setActive(0); } }}
      onBlur={() => { setOpen(false); setSearch(""); }}
      onChange={event => { setSearch(event.target.value); setActive(0); setOpen(true); }}
      onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); setOpen(true);
          setActive(index => Math.max(0, Math.min(matches.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))));
        }
        if (event.key === "Enter" && open) { event.preventDefault(); if (matches[active]) choose(matches[active]); }
      }} />
    {value && !disabled && !open && <button type="button" aria-label={t("clear")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs text-slate-500" onClick={() => onChange("")}>{t("clear")}</button>}
    {open && <div className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border bg-white p-1 shadow-lg dark:border-white/15 dark:bg-[#20242b]">
      <ul role="listbox" id={`${id}-options`} aria-label={label}>
        {matches.map((item, index) => <li key={item.id} id={`${id}-option-${index}`} role="option" aria-selected={item.id === value}>
          <button type="button" tabIndex={-1} onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}
            className={`block w-full rounded px-2 py-2 text-left text-sm ${index === active ? "bg-sky-50 dark:bg-white/10" : ""}`}>
            <span className="block font-medium">{name(item)}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{context(item)}</span>
          </button>
        </li>)}
      </ul>
      {!matches.length && <p role="status" className="px-2 py-2 text-sm text-slate-500">{t("empty")}</p>}
    </div>}
  </div>;
}
