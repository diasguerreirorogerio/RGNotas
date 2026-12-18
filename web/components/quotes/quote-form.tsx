"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { errorCodeKey, fieldIssues } from "@/lib/api-errors";
import { quotes as api, type Quote, type QuoteInput } from "@/lib/api";
import { cleanTaxId, isValidCnpj, isValidCpf, maskCurrency, maskDigits, maskState, maskTaxId, parseCurrency } from "@/lib/masks";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

type Values = {
  companyId: string; customerName: string; customerTaxId: string; customerEmail: string; city: string; state: string;
  description: string; serviceCode: string; municipalityCode: string; amount: string; validUntil: string; notes: string;
};
type Errors = Partial<Record<keyof Values, string>>;

const sixDigits = maskDigits(6);
const sevenDigits = maskDigits(7);

/** The form's starting values: the quote being edited, or an empty quote for the first company. */
export function quoteFormValues(quote: Quote | null, companies: Company[]): Values {
  if (!quote) {
    const company = companies[0];
    return {
      companyId: company?.id ?? "", customerName: "", customerTaxId: "", customerEmail: "", city: "", state: "",
      description: "", serviceCode: company?.defaultServiceCode ?? "", municipalityCode: "", amount: "", validUntil: "", notes: "",
    };
  }
  return {
    companyId: quote.companyId,
    customerName: quote.customer.name,
    customerTaxId: quote.customer.taxId ? maskTaxId(quote.customer.taxId) : "",
    customerEmail: quote.customer.email ?? "",
    city: quote.customer.city ?? "",
    state: quote.customer.state ?? "",
    description: quote.service.description,
    serviceCode: quote.service.code,
    municipalityCode: quote.service.municipalityCode ?? "",
    amount: maskCurrency(String(quote.amountCents)),
    validUntil: quote.validUntil ?? "",
    notes: quote.notes ?? "",
  };
}

/** The request body, or the fields to fix. Optional fields left blank are not sent. */
export function quoteInput(values: Values, t: (key: string) => string): { input: QuoteInput } | { errors: Errors } {
  const errors: Errors = {};
  const amountCents = Math.round(parseCurrency(values.amount || "0") * 100);
  if (!(amountCents > 0)) errors.amount = t("form.invalidAmount");
  const taxId = cleanTaxId(values.customerTaxId);
  if (taxId && !(taxId.length === 11 ? isValidCpf(taxId) : isValidCnpj(taxId))) errors.customerTaxId = t("form.invalidTaxId");
  if (!/^\d{6}$/.test(values.serviceCode)) errors.serviceCode = t("form.invalidCode");
  if (values.municipalityCode && !/^\d{7}$/.test(values.municipalityCode)) errors.municipalityCode = t("form.invalidMunicipality");
  if (Object.keys(errors).length > 0) return { errors };
  const optional = (value: string) => (value.trim() ? value.trim() : undefined);
  return {
    input: {
      companyId: values.companyId,
      customer: { name: values.customerName.trim(), taxId: taxId || undefined, email: optional(values.customerEmail), city: optional(values.city), state: optional(values.state) },
      service: { description: values.description.trim(), code: values.serviceCode, municipalityCode: optional(values.municipalityCode) },
      amountCents,
      notes: optional(values.notes),
      validUntil: optional(values.validUntil),
    },
  };
}

const FIELD_OF: Record<string, keyof Values> = {
  companyId: "companyId", "customer.name": "customerName", "customer.taxId": "customerTaxId", "customer.email": "customerEmail",
  "customer.city": "city", "customer.state": "state", "service.description": "description", "service.code": "serviceCode",
  "service.municipalityCode": "municipalityCode", amountCents: "amount", validUntil: "validUntil", notes: "notes",
};

interface QuoteFormProps {
  open: boolean;
  quote: Quote | null;
  companies: Company[];
  onClose: () => void;
  onSaved: (quote: Quote) => void;
}

/** Create or edit a quote, in a dialog. Mount it when it opens (keyed by the quote), so it starts from that quote. */
export function QuoteForm({ open, quote, companies, onClose, onSaved }: QuoteFormProps) {
  const t = useTranslations("Quotes");
  const tc = useTranslations("Common");
  const te = useTranslations("ApiErrors");
  const apiError = useApiErrorText();
  const [values, setValues] = useState<Values>(() => quoteFormValues(quote, companies));
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (key: keyof Values) => (value: string) => setValues((previous) => ({ ...previous, [key]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    // The companies may arrive after the dialog opened: the first one is the default.
    const result = quoteInput({ ...values, companyId: values.companyId || companies[0]?.id || "" }, t);
    if ("errors" in result) { setErrors(result.errors); return; }
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      const saved = quote ? await api.update(quote.id, result.input) : await api.create(result.input);
      onSaved(saved);
    } catch (cause) {
      const perField: Errors = {};
      for (const issue of fieldIssues(cause)) {
        const key = FIELD_OF[issue.field];
        if (key) perField[key] = te.has(errorCodeKey(issue.code)) ? te(errorCodeKey(issue.code)) : te("invalid");
      }
      setErrors(perField);
      setError(apiError(cause, t("failed")));
    } finally { setSaving(false); }
  }

  const text = (key: keyof Values, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, mask?: (value: string) => string) => (
    <Field label={label} error={errors[key]}>
      {(c) => <input {...c} {...extra} className="field" value={values[key]} onChange={(event) => set(key)(mask ? mask(event.target.value) : event.target.value)} />}
    </Field>
  );

  return (
    <Modal open={open} onClose={onClose} title={quote ? t("editTitle", { number: quote.number }) : t("newTitle")} wide>
      {companies.length === 0 ? <p className="banner banner-warn">{t("form.noCompanies")}</p> : (
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4" aria-busy={saving}>
          <Field label={t("form.company")} error={errors.companyId}>
            {(c) => (
              <Select {...c} value={values.companyId || companies[0]?.id || ""} onChange={(event) => set("companyId")(event.target.value)} disabled={Boolean(quote)}>
                {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
              </Select>
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("customerName", t("form.customerName"), { required: true, maxLength: 300, autoComplete: "off" })}
            {text("customerTaxId", t("form.customerTaxId"), { inputMode: "text", autoComplete: "off" }, maskTaxId)}
            {text("customerEmail", t("form.customerEmail"), { type: "email", maxLength: 254 })}
            <div className="grid grid-cols-[1fr_88px] gap-3">
              {text("city", t("form.city"), { maxLength: 100 })}
              {text("state", t("form.state"), { autoComplete: "off" }, maskState)}
            </div>
          </div>
          <Field label={t("form.description")} error={errors.description}>
            {(c) => <textarea {...c} required maxLength={2000} rows={3} className="field min-h-[84px] py-2" value={values.description} onChange={(event) => set("description")(event.target.value)} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("serviceCode", t("form.serviceCode"), { required: true, inputMode: "numeric", autoComplete: "off" }, sixDigits)}
            {text("municipalityCode", t("form.municipalityCode"), { inputMode: "numeric", autoComplete: "off" }, sevenDigits)}
            {text("amount", t("form.amount"), { required: true, inputMode: "numeric", autoComplete: "off" }, maskCurrency)}
            {text("validUntil", t("form.validUntil"), { type: "date" })}
          </div>
          <Field label={t("form.notes")} hint={t("form.notesHint")} error={errors.notes}>
            {(c) => <textarea {...c} maxLength={2000} rows={3} className="field min-h-[84px] py-2" value={values.notes} onChange={(event) => set("notes")(event.target.value)} />}
          </Field>
          {error && <p role="alert" className="banner banner-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>{tc("cancel")}</Button>
            <Button type="submit" variant="accent" disabled={saving}>{t("form.save")}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
