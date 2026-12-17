import { ModalPortal } from "@/components/modal-portal";
import { X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import type { useDispatchController } from "./use-dispatch-controller";
const control = "rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none transition focus:border-[#1598ef] focus:ring-2 focus:ring-[#1598ef]/20 dark:border-white/10 dark:bg-[#121416] dark:text-slate-100";
export function RiderStatusDialogs({ model }: { model: ReturnType<typeof useDispatchController> }) {
  const { t, message, reasonCode, partial, setPartial, correctingRider, setCorrectingRider, correctRiderId, setCorrectRiderId, correctReason, setCorrectReason, actualCod, setActualCod, setReasonCode, reasonNote, setReasonNote, reasons, reasonLabel, selectedReason, partialReasons, correctRider, savePartial, riders } = model;
  return <>
      {correctingRider && (
        <ModalPortal><div role="dialog" aria-modal="true" aria-labelledby="correct-rider-title" className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/40 p-4">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!correctRiderId || correctReason.trim().length < 3 || correctRiderId === correctingRider.rider?.id) return;
              correctRider.mutate();
            }}
            className="relative my-6 max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl dark:bg-[#181a1d]"
          >
            <div className="sticky top-0 z-10 -mx-6 -mt-6 flex justify-between bg-white px-6 pt-6 dark:bg-[#181a1d]"><h2 id="correct-rider-title" className="font-display text-xl font-bold">
              {t("correctRider")}
            </h2><button type="button" aria-label={t("close")} onClick={() => setCorrectingRider(null)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-white/10"><X size={18}/></button></div>
            <p className="mt-1 text-sm text-slate-500">{correctingRider.trackingNumber}</p>
            <p role="note" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
              {t("correctRiderDescription")}
            </p>
            {message && correctRider.isError ? (
              <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-200">
                {message}
              </p>
            ) : null}
            <div className="mt-4 grid gap-3">
              <label className="text-xs font-bold text-slate-500">
                {t("newRider")}
                <select
                  required
                  aria-label={t("newRider")}
                  value={correctRiderId}
                  onChange={(e) => setCorrectRiderId(e.target.value)}
                  className={`${control} mt-1 w-full`}
                >
                  <option value="">{t("selectRider")}</option>
                  {riders
                    .filter((rider) => rider.id !== correctingRider.rider?.id)
                    .map((rider) => (
                      <option key={rider.id} value={rider.id}>
                        {rider.user.name}
                        {rider.hub?.name ? ` · ${rider.hub.name}` : ""}
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-xs font-bold text-slate-500">
                {t("correctRiderReason")}
                <textarea
                  required
                  minLength={3}
                  aria-label={t("correctRiderReason")}
                  value={correctReason}
                  onChange={(e) => setCorrectReason(e.target.value)}
                  className={`${control} mt-1 min-h-24 w-full`}
                />
              </label>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setCorrectingRider(null);
                  setCorrectRiderId("");
                  setCorrectReason("");
                }}
                className={control}
              >
                {t("cancel")}
              </button>
              <button
                type="submit"
                disabled={correctRider.isPending || !correctRiderId || correctReason.trim().length < 3}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
              >
                {correctRider.isPending ? t("loading") : t("correctRider")}
              </button>
            </div>
          </form>
        </div></ModalPortal>
      )}

      {partial && <Dialog open title={t("partialReturn")} closeLabel={t("close")} onOpenChange={(open) => { if (!open) setPartial(null); }} className="max-w-sm">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-[var(--color-surface-raised)] px-3 py-2">
            <span className="font-mono text-xs font-semibold text-[var(--color-text-primary)]">{partial.trackingNumber}</span>
            <span className="text-xs text-[var(--color-text-secondary)]">{t("originalCod")}: <strong className="tabular-nums text-[var(--color-text-primary)]">{partial.codAmount.toLocaleString()} MMK</strong></span>
          </div>
          {savePartial.isError && <p role="alert" className="mt-3 rounded-[var(--radius-medium)] border border-[var(--color-danger)]/20 bg-[var(--color-danger-subtle)] px-3 py-2 text-sm font-medium text-[var(--color-danger)]">{savePartial.error instanceof Error ? savePartial.error.message : t("loadError")}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (
                actualCod === "" ||
                !reasonCode ||
                (selectedReason?.noteRequired && !reasonNote.trim()) ||
                Number(actualCod) < 0 ||
                Number(actualCod) > partial.codAmount
              ) {
                return;
              }
              savePartial.mutate();
            }}
            className="mt-3 max-h-[min(68dvh,26rem)] overflow-y-auto"
          >
            <label className="form-label form-label--compact">
              {t("reasonCode")}
              <Select
                aria-label={t("reasonCode")}
                required
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value)}
                className="mt-1"
              >
                <option value="">{t("selectReasonCode")}</option>
                {partialReasons.map((reason) => (
                  <option key={reason.id} value={reason.code}>
                    {reasonLabel(reason)}
                  </option>
                ))}
              </Select>
            </label>
            {reasons.isError && <p role="alert" className="mt-1.5 text-xs text-[var(--color-danger)]">{t("reasonCodesLoadError")}</p>}
            {selectedReason?.noteRequired && (
              <label className="form-label form-label--compact mt-3">
                {t("reasonNote")}
                <Textarea
                  aria-label={t("reasonNote")}
                  required
                  value={reasonNote}
                  onChange={(e) => setReasonNote(e.target.value)}
                  className="mt-1"
                />
              </label>
            )}
            <label className="form-label form-label--compact mt-3">
              {t("actualCodCollected")}
              <Input
                autoFocus
                type="number"
                min="0"
                max={partial.codAmount}
                required
                value={actualCod}
                onChange={(e) => setActualCod(e.target.value)}
                inputMode="decimal"
                className="mt-1 tabular-nums"
              />
            </label>
            {Number(actualCod) > partial.codAmount && (
              <p role="alert" className="mt-1.5 text-xs text-[var(--color-danger)]">{t("codCannotExceedOriginal")}</p>
            )}
            <div className="sticky bottom-0 mt-4 flex justify-end gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] pt-3">
              <Button type="button" variant="outlined" size="compact" onClick={() => setPartial(null)}>
                {t("cancel")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="compact"
                disabled={
                  savePartial.isPending ||
                  actualCod === "" ||
                  !reasonCode ||
                  (selectedReason?.noteRequired && !reasonNote.trim()) ||
                  Number(actualCod) > partial.codAmount
                }
              >
                {savePartial.isPending ? t("loading") : t("save")}
              </Button>
            </div>
          </form>
      </Dialog>}


  </>;
}
