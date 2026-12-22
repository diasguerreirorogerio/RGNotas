"use client";

import { useTranslations } from "next-intl";
import { Select } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { maskState, maskTaxId } from "@/lib/masks";
import { emptyTransport, FREIGHT_MODES, type NfeTransportForm } from "@/lib/nfe-form";

interface NfeTransportFieldsProps {
  value: NfeTransportForm | undefined;
  onChange: (value: NfeTransportForm) => void;
  /** The message of the API for a field such as `transport.carrier.taxId`. */
  error: (field: string) => string | undefined;
}

/** Freight of the NF-e: who pays it and, when there is transport, the carrier, the vehicle and the volumes. */
export function NfeTransportFields({ value, onChange, error }: NfeTransportFieldsProps) {
  const t = useTranslations("Nfe.form.transport");
  const tf = useTranslations("Nfe.form");
  const form = value ?? emptyTransport();
  const set = (patch: Partial<NfeTransportForm>) => onChange({ ...form, ...patch });
  const optional = tf("optional");
  const withFreight = form.modFrete !== "9";
  return (
    <Card className="grid items-start gap-4 p-5 sm:grid-cols-6">
      <h2 className="font-medium sm:col-span-6">{t("title")}</h2>
      <Field className="sm:col-span-6" label={t("modFrete")} hint={t("modFreteHint")} error={error("transport.modFrete") ?? error("transport")}>
        {(c) => (
          <Select {...c} value={form.modFrete} onChange={(e) => set({ modFrete: e.target.value as NfeTransportForm["modFrete"] })}>
            {FREIGHT_MODES.map((mode) => <option key={mode} value={mode}>{t(`mode${mode}`)}</option>)}
          </Select>
        )}
      </Field>
      {withFreight && (
        <>
          <h3 className="text-sm font-medium text-text-2 sm:col-span-6">{t("carrier")}</h3>
          <Field className="sm:col-span-3" label={t("carrierTaxId")} error={error("transport.carrier.taxId")} optionalLabel={optional}>{(c) => <Input {...c} autoComplete="off" value={form.carrierTaxId} onChange={(e) => set({ carrierTaxId: maskTaxId(e.target.value) })} />}</Field>
          <Field className="sm:col-span-3" label={t("carrierName")} error={error("transport.carrier.name")} optionalLabel={optional}>{(c) => <Input {...c} maxLength={60} value={form.carrierName} onChange={(e) => set({ carrierName: e.target.value })} />}</Field>
          <Field className="sm:col-span-2" label={t("carrierIe")} hint={t("carrierIeHint")} error={error("transport.carrier.stateRegistration")} optionalLabel={optional}>{(c) => <Input {...c} autoComplete="off" value={form.carrierIe} onChange={(e) => set({ carrierIe: e.target.value })} />}</Field>
          <Field className="sm:col-span-4" label={t("carrierAddress")} error={error("transport.carrier.address")} optionalLabel={optional}>{(c) => <Input {...c} maxLength={60} value={form.carrierAddress} onChange={(e) => set({ carrierAddress: e.target.value })} />}</Field>
          <Field className="sm:col-span-4" label={t("carrierCity")} error={error("transport.carrier.city")} optionalLabel={optional}>{(c) => <Input {...c} maxLength={60} value={form.carrierCity} onChange={(e) => set({ carrierCity: e.target.value })} />}</Field>
          <Field className="sm:col-span-2" label={t("carrierState")} error={error("transport.carrier.state")} optionalLabel={optional}>{(c) => <Input {...c} maxLength={2} placeholder="GO" value={form.carrierState} onChange={(e) => set({ carrierState: maskState(e.target.value) })} />}</Field>

          <h3 className="text-sm font-medium text-text-2 sm:col-span-6">{t("vehicle")}</h3>
          <Field className="sm:col-span-2" label={t("plate")} hint={t("plateHint")} error={error("transport.vehicle.plate")} optionalLabel={optional}>{(c) => <Input {...c} autoComplete="off" maxLength={8} placeholder="ABC1D23" value={form.plate} onChange={(e) => set({ plate: e.target.value.toUpperCase() })} />}</Field>
          <Field className="sm:col-span-2" label={t("plateState")} error={error("transport.vehicle.state")} optionalLabel={optional}>{(c) => <Input {...c} maxLength={2} value={form.plateState} onChange={(e) => set({ plateState: maskState(e.target.value) })} />}</Field>
          <Field className="sm:col-span-2" label={t("rntc")} error={error("transport.vehicle.rntc")} optionalLabel={optional}>{(c) => <Input {...c} maxLength={20} value={form.rntc} onChange={(e) => set({ rntc: e.target.value })} />}</Field>

          <h3 className="text-sm font-medium text-text-2 sm:col-span-6">{t("volumes")}</h3>
          <Field className="sm:col-span-2" label={t("quantity")} error={error("transport.volumes[0].quantity")} optionalLabel={optional}>{(c) => <Input {...c} inputMode="numeric" value={form.quantity} onChange={(e) => set({ quantity: e.target.value.replace(/\D/g, "") })} />}</Field>
          <Field className="sm:col-span-2" label={t("species")} error={error("transport.volumes[0].species")} optionalLabel={optional}>{(c) => <Input {...c} maxLength={60} placeholder={t("speciesPlaceholder")} value={form.species} onChange={(e) => set({ species: e.target.value })} />}</Field>
          <Field className="sm:col-span-2" label={t("brand")} error={error("transport.volumes[0].brand")} optionalLabel={optional}>{(c) => <Input {...c} maxLength={60} value={form.brand} onChange={(e) => set({ brand: e.target.value })} />}</Field>
          <Field className="sm:col-span-2" label={t("numbering")} error={error("transport.volumes[0].numbering")} optionalLabel={optional}>{(c) => <Input {...c} maxLength={60} value={form.numbering} onChange={(e) => set({ numbering: e.target.value })} />}</Field>
          <Field className="sm:col-span-2" label={t("netWeight")} error={error("transport.volumes[0].netWeight")} optionalLabel={optional}>{(c) => <Input {...c} inputMode="decimal" placeholder="0,000" value={form.netWeight} onChange={(e) => set({ netWeight: e.target.value.replace(/[^\d.,]/g, "") })} />}</Field>
          <Field className="sm:col-span-2" label={t("grossWeight")} error={error("transport.volumes[0].grossWeight")} optionalLabel={optional}>{(c) => <Input {...c} inputMode="decimal" placeholder="0,000" value={form.grossWeight} onChange={(e) => set({ grossWeight: e.target.value.replace(/[^\d.,]/g, "") })} />}</Field>
        </>
      )}
    </Card>
  );
}
