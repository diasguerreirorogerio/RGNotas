"use client";

import { useTranslations } from "next-intl";
import { Field, Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { NFE_ICMS_CSTS, type NfeIcmsCst, type NfeSettings } from "@/lib/nfe";
import { parseRate } from "@/components/companies/simples-ibs-cbs-fields";

/** The defaults of the regime normal (CRT 3, Lucro Presumido or Real), as typed: rates in percent with a comma or a dot. */
export interface RegimeNormalValues { icmsCst: NfeIcmsCst; pICMS: string; pPIS: string; pCOFINS: string }

const rateText = (value: number | null | undefined) => (value == null ? "" : String(value).replace(".", ","));

export function regimeNormalValuesOf(settings: NfeSettings): RegimeNormalValues {
  return { icmsCst: NFE_ICMS_CSTS.find((cst) => cst === settings.defaultIcmsCst) ?? "00", pICMS: rateText(settings.pICMS), pPIS: rateText(settings.pPIS), pCOFINS: rateText(settings.pCOFINS) };
}

/** What the API takes, or null when a typed rate is not a percent from 0 to 100. An empty rate clears it. */
export function regimeNormalInput(values: RegimeNormalValues): { defaultIcmsCst: NfeIcmsCst; pICMS: number | null; pPIS: number | null; pCOFINS: number | null } | null {
  const [pICMS, pPIS, pCOFINS] = [values.pICMS, values.pPIS, values.pCOFINS].map(parseRate);
  if ([pICMS, pPIS, pCOFINS].some((rate) => Number.isNaN(rate))) return null;
  return { defaultIcmsCst: values.icmsCst, pICMS, pPIS, pCOFINS };
}

const rateInput = (text: string) => text.replace(/[^\d.,]/g, "").slice(0, 8);

/** Only for a company of the regime normal (CRT 3): the CST of the ICMS and the ICMS, PIS and COFINS rates of the items. */
export function RegimeNormalFields({ values, onChange, disabled, error }: { values: RegimeNormalValues; onChange: (patch: Partial<RegimeNormalValues>) => void; disabled?: boolean; error?: string }) {
  const t = useTranslations("Nfe.settings.normal");
  return (
    <fieldset data-testid="regime-normal" className="flex flex-col gap-3 rounded-[12px] border border-border p-4 sm:col-span-2">
      <legend className="px-1 text-sm font-medium">{t("title")}</legend>
      <p className="text-[13px] text-text-3">{t("hint")}</p>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label={t("icmsCst")}>
            {(control) => (
              <Select {...control} value={values.icmsCst} disabled={disabled} onChange={(event) => onChange({ icmsCst: event.target.value as NfeIcmsCst })}>
                {NFE_ICMS_CSTS.map((cst) => <option key={cst} value={cst}>{t(`icms${cst}`)}</option>)}
              </Select>
            )}
          </Field>
        </div>
        <Field label={t("pICMS")} error={error}>
          {(control) => <Input {...control} inputMode="decimal" autoComplete="off" placeholder="18" value={values.pICMS} disabled={disabled} onChange={(event) => onChange({ pICMS: rateInput(event.target.value) })} />}
        </Field>
        <div />
        <Field label={t("pPIS")} hint={t("pisCofinsHint")}>
          {(control) => <Input {...control} inputMode="decimal" autoComplete="off" placeholder="0,65" value={values.pPIS} disabled={disabled} onChange={(event) => onChange({ pPIS: rateInput(event.target.value) })} />}
        </Field>
        <Field label={t("pCOFINS")}>
          {(control) => <Input {...control} inputMode="decimal" autoComplete="off" placeholder="3" value={values.pCOFINS} disabled={disabled} onChange={(event) => onChange({ pCOFINS: rateInput(event.target.value) })} />}
        </Field>
      </div>
    </fieldset>
  );
}
