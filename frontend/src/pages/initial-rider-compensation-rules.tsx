import { useId, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

export type InitialCompensationRule = {
  townshipId: string;
  method: "PERCENTAGE" | "FIXED" | "HYBRID";
  fixedUnit?: "PER_DELIVERY" | "PER_PARCEL" | "BASE_PLUS_ADDITIONAL";
  baseAmount?: number;
  additionalParcelAmount?: number;
  percentageRateBps?: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
};

type TownshipOption = {
  id: string;
  nameEn: string;
  nameMy?: string | null;
  deliveryFee: number | null;
  district?: { nameEn: string; regionState?: { nameEn: string } };
};

type DraftRule = InitialCompensationRule & {
  preview?: { feeBase: number; finalAmount: number; maxCompensation: number; withinFeeLimit: boolean };
  previewError?: string;
};

type Preview = { feeBase: number; finalAmount: number; maxCompensation: number; withinFeeLimit: boolean };

const control = "min-h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#0098FF] focus:ring-2 focus:ring-[#0098FF]/15 dark:border-white/10 dark:bg-[#121416] dark:text-slate-100";
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export function InitialRiderCompensationRules({
  townships,
  language,
  disabled = false,
  onRulesChange,
  onValidityChange,
}: {
  townships: TownshipOption[];
  language: string | undefined;
  disabled?: boolean;
  onRulesChange: (rules: InitialCompensationRule[]) => void;
  onValidityChange: (valid: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [rules, setRules] = useState<DraftRule[]>([]);
  const previewMutation = useMutation({
    mutationFn: (rule: InitialCompensationRule) => api<Preview>("/finance/rider-compensation-rules/preview", {
      method: "POST",
      body: JSON.stringify({
        townshipId: rule.townshipId,
        method: rule.method,
        fixedUnit: rule.fixedUnit,
        baseAmount: rule.baseAmount,
        additionalParcelAmount: rule.additionalParcelAmount,
        percentageRateBps: rule.percentageRateBps,
        previewDate: today(),
        eligibleParcelCount: 1,
      }),
    }).then((response) => response.data),
  });
  const selectedIds = useMemo(() => new Set(rules.map((rule) => rule.townshipId)), [rules]);
  const options = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return townships.filter((township) => !selectedIds.has(township.id) && (!needle || [township.nameEn, township.nameMy, township.district?.nameEn, township.district?.regionState?.nameEn].filter(Boolean).some((value) => value!.toLocaleLowerCase().includes(needle)))).slice(0, 30);
  }, [search, selectedIds, townships]);

  const publish = (next: DraftRule[]) => {
    setRules(next);
    onRulesChange(next.map(({ preview: _preview, previewError: _previewError, ...rule }) => rule));
    onValidityChange(next.every((rule) => rule.preview?.withinFeeLimit === true) && next.length > 0);
  };
  const addTownship = (township: TownshipOption) => {
    const next = [...rules, {
      townshipId: township.id,
      method: "PERCENTAGE" as const,
      percentageRateBps: 0,
      effectiveFrom: today(),
      effectiveTo: null,
    }];
    publish(next);
    setSearch("");
    setOpen(false);
    searchRef.current?.focus();
  };
  const updateRule = (index: number, patch: Partial<InitialCompensationRule>) => {
    const next = rules.map((rule, row) => row === index ? { ...rule, ...patch, preview: undefined, previewError: undefined } : rule);
    publish(next);
  };
  const removeRule = (index: number) => publish(rules.filter((_rule, row) => row !== index));
  const townshipLabel = (township: TownshipOption) => language === "my" && township.nameMy
    ? township.nameMy
    : `${township.district?.regionState?.nameEn ? `${township.district.regionState.nameEn} · ` : ""}${township.district?.nameEn ? `${township.district.nameEn} · ` : ""}${township.nameEn}`;

  const preview = async (index: number) => {
    const rule = rules[index];
    if (!rule) return;
    const { preview: _preview, previewError: _previewError, ...payload } = rule;
    try {
      const result = await previewMutation.mutateAsync(payload);
      const next = rules.map((item, row) => row === index ? { ...item, preview: result, previewError: undefined } : item);
      publish(next);
    } catch (error) {
      const next = rules.map((item, row) => row === index ? { ...item, preview: undefined, previewError: error instanceof Error ? error.message : t("compensationPreviewError") } : item);
      publish(next);
    }
  };

  return (
    <fieldset className="min-w-0 w-full space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-3 sm:p-4">
      <legend className="text-sm font-semibold text-[var(--color-text-primary)]">{t("townshipCompensationRules")}</legend>
      <p className="-mt-2 text-xs leading-relaxed text-[var(--color-text-muted)]">{t("townshipCompensationDescription")}</p>
      {disabled ? <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{t("salaryVariableCompensationRequired")}</p> : <div className="relative">
        <label htmlFor={`${id}-search`} className="sr-only">{t("searchTownships")}</label>
        <div className="relative">
          <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
          <input
            ref={searchRef}
            id={`${id}-search`}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={`${id}-options`}
            aria-activedescendant={open && options[activeIndex] ? `${id}-option-${options[activeIndex]!.id}` : undefined}
            value={search}
            onFocus={() => setOpen(true)}
            onChange={(event) => { setSearch(event.target.value); setActiveIndex(0); setOpen(true); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActiveIndex((value) => Math.min(value + 1, Math.max(0, options.length - 1))); }
              if (event.key === "ArrowUp") { event.preventDefault(); setActiveIndex((value) => Math.max(0, value - 1)); }
              if (event.key === "Enter" && open && options[activeIndex]) { event.preventDefault(); addTownship(options[activeIndex]!); }
              if (event.key === "Escape") setOpen(false);
            }}
            className={`${control} pl-9 pr-9`}
            placeholder={t("searchTownships")}
          />
          <ChevronDown aria-hidden="true" size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
        </div>
        {open && <ul id={`${id}-options`} role="listbox" aria-label={t("townshipOptions")} className="absolute z-20 mt-1 max-h-52 w-full overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-lg">
          {options.map((township, index) => <li
            id={`${id}-option-${township.id}`}
            role="option"
            aria-selected={index === activeIndex}
            key={township.id}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setActiveIndex(index)}
            onClick={() => addTownship(township)}
            className={`flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-sm ${index === activeIndex ? "bg-[var(--color-surface-raised)] text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)]"}`}
          ><span className="min-w-0 truncate">{townshipLabel(township)}</span><span className="shrink-0 text-xs tabular-nums text-[var(--color-text-muted)]">{township.deliveryFee == null ? t("notSet", { defaultValue: "Not set" }) : `${township.deliveryFee.toLocaleString()} MMK`}</span></li>)}
          {options.length === 0 && <li className="px-2 py-3 text-center text-xs text-[var(--color-text-muted)]">{t("noTownshipsFound")}</li>}
          {townships.length - selectedIds.size > options.length && <li className="px-2 py-1 text-center text-[10px] text-[var(--color-text-muted)]">{t("townshipSearchLimit", { count: options.length })}</li>}
        </ul>}
      </div>}

      {!disabled && (rules.length === 0 ? <p className="rounded-lg border border-dashed border-[var(--color-border)] px-3 py-4 text-center text-xs text-[var(--color-text-muted)]">{t("noTownshipCompensationRules")}</p> : <ol className="space-y-3">
        {rules.map((rule, index) => {
          const township = townships.find((item) => item.id === rule.townshipId);
          if (!township) return null;
          const updateNumber = (field: "baseAmount" | "additionalParcelAmount" | "percentageRateBps", value: string) => updateRule(index, { [field]: value === "" ? undefined : Number(value) } as Partial<InitialCompensationRule>);
          return <li key={rule.townshipId} className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
            <div className="flex min-w-0 items-start justify-between gap-2">
              <div className="min-w-0"><h3 className="truncate text-sm font-semibold text-[var(--color-text-primary)]">{townshipLabel(township)}</h3><p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{t("currentDeliveryFee")}: <span className="font-semibold tabular-nums">{township.deliveryFee == null ? t("notSet", { defaultValue: "Not set" }) : `${township.deliveryFee.toLocaleString()} MMK`}</span></p></div>
              <Button type="button" variant="secondary" size="compact" aria-label={`${t("removeCompensationRule")} — ${township.nameEn}`} onClick={() => removeRule(index)}><X size={14} aria-hidden="true" />{t("remove")}</Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("compensationMethod")}<select aria-label={`${t("compensationMethod")} — ${township.nameEn}`} value={rule.method} onChange={(event) => {
                const method = event.target.value as InitialCompensationRule["method"];
                updateRule(index, { method, ...(method === "PERCENTAGE" ? { fixedUnit: undefined, baseAmount: undefined, additionalParcelAmount: undefined } : method === "FIXED" ? { percentageRateBps: undefined, fixedUnit: rule.fixedUnit ?? "PER_DELIVERY" } : { fixedUnit: rule.fixedUnit ?? "PER_DELIVERY" }) });
              }} className={`${control} mt-1`}><option value="PERCENTAGE">{t("compMethodPercentage")}</option><option value="FIXED">{t("compMethodFixed")}</option><option value="HYBRID">{t("compMethodHybrid")}</option></select></label>
              {(rule.method === "FIXED" || rule.method === "HYBRID") && <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("fixedUnit")}<select aria-label={`${t("fixedUnit")} — ${township.nameEn}`} value={rule.fixedUnit ?? "PER_DELIVERY"} onChange={(event) => updateRule(index, { fixedUnit: event.target.value as InitialCompensationRule["fixedUnit"], additionalParcelAmount: event.target.value === "BASE_PLUS_ADDITIONAL" ? rule.additionalParcelAmount ?? 0 : undefined })} className={`${control} mt-1`}><option value="PER_DELIVERY">{t("fixedPerDelivery")}</option><option value="PER_PARCEL">{t("fixedPerParcel")}</option><option value="BASE_PLUS_ADDITIONAL">{t("fixedBasePlusAdditional")}</option></select></label>}
              {(rule.method === "FIXED" || rule.method === "HYBRID") && <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{rule.fixedUnit === "PER_PARCEL" ? t("amountPerParcel") : t("baseAmountMmk")}<input aria-label={`${rule.fixedUnit === "PER_PARCEL" ? t("amountPerParcel") : t("baseAmountMmk")} — ${township.nameEn}`} type="number" min="0" max="2147483647" step="1" value={rule.baseAmount ?? ""} onChange={(event) => updateNumber("baseAmount", event.target.value)} className={`${control} mt-1`} /></label>}
              {rule.fixedUnit === "BASE_PLUS_ADDITIONAL" && <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("additionalParcelAmountMmk")}<input aria-label={`${t("additionalParcelAmountMmk")} — ${township.nameEn}`} type="number" min="0" max="2147483647" step="1" value={rule.additionalParcelAmount ?? ""} onChange={(event) => updateNumber("additionalParcelAmount", event.target.value)} className={`${control} mt-1`} /></label>}
              {(rule.method === "PERCENTAGE" || rule.method === "HYBRID") && <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("percentageRate")}<input aria-label={`${t("percentageRate")} — ${township.nameEn}`} type="number" min="0" max="100" step="0.01" value={rule.percentageRateBps == null ? "" : rule.percentageRateBps / 100} onChange={(event) => updateNumber("percentageRateBps", event.target.value === "" ? "" : String(Math.round(Number(event.target.value) * 100)))} className={`${control} mt-1`} /></label>}
              <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("effectiveFrom")}<input aria-label={`${t("effectiveFrom")} — ${township.nameEn}`} type="date" value={rule.effectiveFrom} onChange={(event) => updateRule(index, { effectiveFrom: event.target.value })} className={`${control} mt-1`} /></label>
              <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("effectiveToOptional")}<input aria-label={`${t("effectiveToOptional")} — ${township.nameEn}`} type="date" min={rule.effectiveFrom} value={rule.effectiveTo ?? ""} onChange={(event) => updateRule(index, { effectiveTo: event.target.value || null })} className={`${control} mt-1`} /></label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
              <Button type="button" variant="outlined" size="compact" disabled={previewMutation.isPending || (rule.method !== "PERCENTAGE" && rule.baseAmount == null) || ((rule.method === "PERCENTAGE" || rule.method === "HYBRID") && rule.percentageRateBps == null)} onClick={() => void preview(index)}>{previewMutation.isPending ? t("calculating") : t("previewCompensation")}</Button>
              {rule.preview && (rule.preview.withinFeeLimit
                ? <p role="status" className="text-xs font-semibold text-emerald-700 dark:text-emerald-300"><Check aria-hidden="true" size={13} className="mr-1 inline" />{t("compensationPreviewSummary", { amount: rule.preview.finalAmount.toLocaleString(), fee: rule.preview.feeBase.toLocaleString(), max: rule.preview.maxCompensation.toLocaleString() })}</p>
                : <p role="alert" className="text-xs font-semibold text-[var(--color-danger)]">{t("compensationExceedsFee", { amount: rule.preview.finalAmount.toLocaleString(), fee: rule.preview.feeBase.toLocaleString() })}</p>)}
              {rule.previewError && <p role="alert" className="w-full text-xs text-[var(--color-danger)]">{rule.previewError}</p>}
            </div>
          </li>;
        })}
      </ol>)}
      <p className="text-[11px] leading-relaxed text-[var(--color-text-muted)]">{t("compensationFeeSnapshotNote")}</p>
    </fieldset>
  );
}
