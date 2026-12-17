"use client";

import { useTranslations } from "next-intl";
import type { SchedulePixCharge } from "@/lib/types";
import { Field } from "@/components/ui/input";

/** The form state of "Cobrar com Pix": off, or the options of the charge made for each note. */
export interface PixChargeState { on: boolean; dueDays: string; sendEmail: boolean; remind: boolean }
export const PIX_CHARGE_OFF: PixChargeState = { on: false, dueDays: "3", sendEmail: true, remind: false };

export function pixChargeStateOf(charge: SchedulePixCharge | null | undefined): PixChargeState {
  return charge ? { on: true, dueDays: String(charge.dueDays), sendEmail: charge.sendEmail, remind: charge.remind } : PIX_CHARGE_OFF;
}

/** The options to send, or null when off. `undefined` when the due days are not 1 to 30. */
export function pixChargeOf(state: PixChargeState): SchedulePixCharge | null | undefined {
  if (!state.on) return null;
  const dueDays = Number(state.dueDays);
  if (!Number.isInteger(dueDays) || dueDays < 1 || dueDays > 30) return undefined;
  return { dueDays, sendEmail: state.sendEmail, remind: state.remind };
}

interface Props { value: PixChargeState; onChange: (next: PixChargeState) => void; error?: string }

/** "Cobrar com Pix a cada nota": each note the schedule issues gets a Pix charge once it is authorized. */
export function SchedulePixChargeFields({ value, onChange, error }: Props) {
  const t = useTranslations("Schedules.pix");
  const set = (patch: Partial<PixChargeState>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="flex flex-col gap-3">
      <label className="flex items-center gap-2 text-[14px] text-text">
        <input type="checkbox" checked={value.on} onChange={(e) => set({ on: e.target.checked })} />
        {t("toggle")}
      </label>
      {value.on && (
        <div className="flex flex-col gap-3 border-l-2 border-border pl-4">
          <p className="text-[12.5px] text-text-3">{t("hint")}</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t("dueDays")} hint={t("dueDaysHint")} error={error}>
              {(c) => <input {...c} type="number" inputMode="numeric" min={1} max={30} value={value.dueDays} onChange={(e) => set({ dueDays: e.target.value })} />}
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[14px] text-text">
            <input type="checkbox" checked={value.sendEmail} onChange={(e) => set({ sendEmail: e.target.checked })} />
            {t("sendEmail")}
          </label>
          <label className="flex items-center gap-2 text-[14px] text-text">
            <input type="checkbox" checked={value.remind} onChange={(e) => set({ remind: e.target.checked })} />
            {t("remind")}
          </label>
        </div>
      )}
    </fieldset>
  );
}
