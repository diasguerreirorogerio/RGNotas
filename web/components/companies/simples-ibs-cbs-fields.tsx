"use client";

import { useTranslations } from "next-intl";
import { Field, Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { NFE_CATIVSN, type NfeCAtivSN, type NfeSettings } from "@/lib/nfe";

/** The IBS/CBS of the Simples Nacional (NT 2026.005), as typed: rates in percent with a comma or a dot. */
export interface SimplesIbsCbsValues { on: boolean; cAtivSN: NfeCAtivSN; pIBSSN: string; pCBSSN: string }

const rateText = (value: number | null | undefined) => (value == null ? "" : String(value).replace(".", ","));

export function simplesIbsCbsValuesOf(settings: NfeSettings): SimplesIbsCbsValues {
  return { on: settings.ibsCbsSimples ?? false, cAtivSN: NFE_CATIVSN.find((code) => code === settings.cAtivSN) ?? "01", pIBSSN: rateText(settings.pIBSSN), pCBSSN: rateText(settings.pCBSSN) };
}

/** A typed rate as a number, or null when empty; NaN when it is not a percent from 0 to 100. */
export function parseRate(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed.replace(",", "."));
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : Number.NaN;
}

/** Can it be saved? On needs both rates; a rate that is typed must be a valid percent either way. */
export function simplesIbsCbsValid(values: SimplesIbsCbsValues): boolean {
  const ibs = parseRate(values.pIBSSN);
  const cbs = parseRate(values.pCBSSN);
  if (Number.isNaN(ibs) || Number.isNaN(cbs)) return false;
  return !values.on || (ibs !== null && cbs !== null);
}

const rateInput = (text: string) => text.replace(/[^\d.,]/g, "").slice(0, 8);

/** Only for a Simples Nacional company (CRT 1): the MEI never informs IBS/CBS in the note. */
export function SimplesIbsCbsFields({ values, onChange, disabled, error }: { values: SimplesIbsCbsValues; onChange: (patch: Partial<SimplesIbsCbsValues>) => void; disabled?: boolean; error?: string }) {
  const t = useTranslations("Nfe.settings.ibsCbs");
  return (
    <fieldset data-testid="simples-ibs-cbs" className="flex flex-col gap-3 rounded-[12px] border border-border p-4 sm:col-span-2">
      <legend className="px-1 text-sm font-medium">{t("title")}</legend>
      <p className="text-[13px] text-text-3">{t("intro")}</p>
      <label className="flex items-center gap-2 text-sm text-text-2">
        <input type="checkbox" checked={values.on} disabled={disabled} onChange={(event) => onChange({ on: event.target.checked })} />
        {t("toggle")}
      </label>
      {values.on && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t("cAtivSN")} hint={t("cAtivSNHint")}>
              {(control) => (
                <Select {...control} value={values.cAtivSN} disabled={disabled} onChange={(event) => onChange({ cAtivSN: event.target.value as NfeCAtivSN })}>
                  {NFE_CATIVSN.map((code) => <option key={code} value={code}>{t(`cAtivSN${code}`)}</option>)}
                </Select>
              )}
            </Field>
          </div>
          <Field label={t("pIBSSN")} hint={t("ratesHint")} error={error} required>
            {(control) => <Input {...control} inputMode="decimal" autoComplete="off" placeholder="0,10" value={values.pIBSSN} disabled={disabled} onChange={(event) => onChange({ pIBSSN: rateInput(event.target.value) })} />}
          </Field>
          <Field label={t("pCBSSN")} required>
            {(control) => <Input {...control} inputMode="decimal" autoComplete="off" placeholder="0,90" value={values.pCBSSN} disabled={disabled} onChange={(event) => onChange({ pCBSSN: rateInput(event.target.value) })} />}
          </Field>
        </div>
      )}
    </fieldset>
  );
}
