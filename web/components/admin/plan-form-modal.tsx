"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { formatBrl, platformAdmin, type PlatformPlan, type PlatformPlanSaveResult } from "@/lib/platform-admin";
import { bodyFromForm, changesOf, discountPercent, formFromPlan, parseBrlCents, type PlanFormError, type PlanFormState } from "@/lib/plan-admin-form";
import { useApiErrorText } from "@/lib/use-api-error";

interface PlanFormModalProps {
  /** The plan to edit; null creates a new one. */
  plan: PlatformPlan | null;
  open: boolean;
  onClose: () => void;
  onSaved: (result: PlatformPlanSaveResult) => void;
}

/** Admin → Planos: edit or create a plan. A price change is confirmed before it is saved. */
export function PlanFormModal({ plan, open, onClose, onSaved }: PlanFormModalProps) {
  const t = useTranslations("AdminPlans");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [form, setForm] = useState<PlanFormState>(() => formFromPlan(plan));
  const [errors, setErrors] = useState<PlanFormError[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof PlanFormState>(key: K, value: PlanFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setConfirming(false);
  };
  const fieldError = (key: PlanFormError) => (errors.includes(key) ? t(`errors.${key}`) : undefined);
  const monthly = parseBrlCents(form.monthly);
  const annual = parseBrlCents(form.annual);
  const percent = discountPercent(monthly, annual);
  const priceChanged = !!plan && (monthly !== plan.monthlyPriceCents || annual !== plan.annualMonthlyCents);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const result = bodyFromForm(form, plan);
    if ("errors" in result) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    // A price change on a plan with subscribers is confirmed: who keeps which price.
    if (priceChanged && plan && plan.subscribers.total > 0 && !confirming) {
      setConfirming(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = plan ? await platformAdmin.updatePlan(plan.slug, changesOf(result.body, plan)) : await platformAdmin.createPlan(result.body);
      onSaved(saved);
    } catch (cause) {
      setError(apiError(cause, t("errors.generic")));
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={plan ? t("editTitle", { name: plan.name }) : t("createTitle")} wide>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        {!plan && (
          <Field label={t("fields.slug")} hint={t("fields.slugHint")} error={fieldError("slug")} required>
            {(control) => <Input {...control} value={form.slug} maxLength={20} onChange={(e) => set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} />}
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("fields.name")} error={fieldError("name")} required>
            {(control) => <Input {...control} value={form.name} maxLength={50} onChange={(e) => set("name", e.target.value)} />}
          </Field>
          <Field label={t("fields.allowance")} hint={t("fields.allowanceHint")} error={fieldError("allowance")} required>
            {(control) => <Input {...control} inputMode="numeric" value={form.allowance} onChange={(e) => set("allowance", e.target.value.replace(/\D/g, ""))} />}
          </Field>
        </div>
        <Field label={t("fields.description")} hint={t("fields.descriptionHint")}>
          {(control) => <Input {...control} value={form.description} maxLength={500} onChange={(e) => set("description", e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("fields.monthly")} hint={t("fields.monthlyHint")} error={fieldError("monthly")} required>
            {(control) => <Input {...control} inputMode="decimal" placeholder="59,90" value={form.monthly} onChange={(e) => set("monthly", e.target.value)} />}
          </Field>
          <Field
            label={t("fields.annual")}
            hint={percent > 0 && annual !== null ? t("fields.annualHintDiscount", { percent, total: formatBrl(annual * 12, locale) }) : t("fields.annualHint")}
            error={fieldError("annual")}
            required
          >
            {(control) => <Input {...control} inputMode="decimal" placeholder="41,90" value={form.annual} onChange={(e) => set("annual", e.target.value)} />}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("fields.companies")} hint={t("fields.companiesHint")} error={fieldError("companies")}>
            {(control) => <Input {...control} inputMode="numeric" value={form.companies} onChange={(e) => set("companies", e.target.value.replace(/\D/g, ""))} />}
          </Field>
          <Field label={t("fields.dailyLimit")} hint={t("fields.dailyLimitHint")} error={fieldError("dailyLimit")}>
            {(control) => <Input {...control} inputMode="numeric" value={form.dailyLimit} onChange={(e) => set("dailyLimit", e.target.value.replace(/\D/g, ""))} />}
          </Field>
          <Field label={t("fields.support")}>
            {(control) => (
              <Select {...control} value={form.supportTier} onChange={(e) => set("supportTier", e.target.value as PlanFormState["supportTier"])}>
                {(["community", "email", "priority"] as const).map((tier) => <option key={tier} value={tier}>{t(`support.${tier}`)}</option>)}
              </Select>
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("fields.visibility")}>
            {(control) => (
              <Select {...control} value={form.visibility} onChange={(e) => set("visibility", e.target.value as PlanFormState["visibility"])}>
                <option value="public">{t("visibility.public")}</option>
                <option value="unlisted">{t("visibility.unlisted")}</option>
              </Select>
            )}
          </Field>
          <Field label={t("fields.sortOrder")} hint={t("fields.sortOrderHint")} error={fieldError("sortOrder")}>
            {(control) => <Input {...control} inputMode="numeric" value={form.sortOrder} onChange={(e) => set("sortOrder", e.target.value.replace(/\D/g, ""))} />}
          </Field>
        </div>
        <Toggle checked={form.sellable} onChange={(value) => set("sellable", value)} label={t("fields.sellable")} description={t("fields.sellableHint")} />
        <Toggle checked={form.featured} onChange={(value) => set("featured", value)} label={t("fields.featured")} description={t("fields.featuredHint")} />

        {confirming && plan && (
          <div role="alert" className="rounded-[10px] border border-warn/40 bg-warn/10 p-3 text-[13.5px] text-warn">
            {t("confirmPrice", { paying: plan.subscribers.paying, total: plan.subscribers.total })}
          </div>
        )}
        {error && <p role="alert" className="text-[13.5px] text-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" variant="accent" loading={saving}>{confirming ? t("confirmSave") : plan ? t("save") : t("create")}</Button>
        </div>
      </form>
    </Modal>
  );
}
