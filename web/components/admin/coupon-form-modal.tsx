"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { platformAdmin, type PlatformCoupon } from "@/lib/platform-admin";
import { bodyFromForm, editBody, formFromCoupon, type CouponFormError, type CouponFormState } from "@/lib/coupon-admin-form";
import { useApiErrorText } from "@/lib/use-api-error";

interface CouponFormModalProps {
  /** The coupon to edit; null creates a new one. */
  coupon: PlatformCoupon | null;
  open: boolean;
  onClose: () => void;
  onSaved: (coupon: PlatformCoupon) => void;
  /** Plans of the catalog (Admin → Planos), to limit the coupon to some of them. */
  plans: { slug: string; name: string }[];
}

/** Admin → Cupons: create a coupon, or change its limits (the code and the discount stay). */
export function CouponFormModal({ coupon, open, onClose, onSaved, plans }: CouponFormModalProps) {
  const t = useTranslations("AdminCoupons");
  const apiError = useApiErrorText();
  const [form, setForm] = useState<CouponFormState>(() => formFromCoupon(coupon));
  const [errors, setErrors] = useState<CouponFormError[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof CouponFormState>(key: K, value: CouponFormState[K]) => setForm((current) => ({ ...current, [key]: value }));
  const fieldError = (key: CouponFormError) => (errors.includes(key) ? t(`errors.${key}`) : undefined);
  const togglePlan = (slug: string) =>
    set("planSlugs", form.planSlugs.includes(slug) ? form.planSlugs.filter((s) => s !== slug) : [...form.planSlugs, slug]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const result = bodyFromForm(form);
    if ("errors" in result) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    setSaving(true);
    setError(null);
    try {
      onSaved(coupon ? await platformAdmin.updateCoupon(coupon.id, editBody(result.body)) : await platformAdmin.createCoupon(result.body));
    } catch (cause) {
      setError(apiError(cause, t("errors.generic")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={coupon ? t("editTitle", { code: coupon.code }) : t("createTitle")} wide>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("fields.code")} hint={coupon ? t("fields.codeLocked") : t("fields.codeHint")} error={fieldError("code")} required>
            {(control) => <Input {...control} value={form.code} maxLength={30} disabled={!!coupon} className="font-mono uppercase" onChange={(e) => set("code", e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} />}
          </Field>
          <Field label={t("fields.description")} hint={t("fields.descriptionHint")}>
            {(control) => <Input {...control} value={form.description} maxLength={200} onChange={(e) => set("description", e.target.value)} />}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("fields.kind")}>
            {(control) => (
              <Select {...control} value={form.kind} disabled={!!coupon} onChange={(e) => { set("kind", e.target.value as CouponFormState["kind"]); set("value", ""); }}>
                <option value="percent">{t("kind.percent")}</option>
                <option value="amount">{t("kind.amount")}</option>
              </Select>
            )}
          </Field>
          <Field label={form.kind === "percent" ? t("fields.percent") : t("fields.amount")} hint={coupon ? t("fields.valueLocked") : t("fields.valueHint")} error={fieldError("value")} required>
            {(control) => <Input {...control} inputMode={form.kind === "percent" ? "numeric" : "decimal"} placeholder={form.kind === "percent" ? "10" : "50,00"} value={form.value} disabled={!!coupon} onChange={(e) => set("value", e.target.value)} />}
          </Field>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] text-text-2">{t("fields.plans")}</legend>
          <div className="flex flex-wrap gap-2">
            {plans.map((plan) => {
              const on = form.planSlugs.includes(plan.slug);
              return (
                <button key={plan.slug} type="button" aria-pressed={on} onClick={() => togglePlan(plan.slug)} className={on ? "rounded-full border border-accent bg-accent-surface px-3 py-1 text-[13px] text-text" : "rounded-full border border-border px-3 py-1 text-[13px] text-text-3 hover:text-text"}>
                  {plan.name}
                </button>
              );
            })}
          </div>
          <p className="text-[12px] text-text-3">{form.planSlugs.length === 0 ? t("fields.plansAll") : t("fields.plansSome")}</p>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("fields.cycles")}>
            {(control) => (
              <Select {...control} value={form.cycles} onChange={(e) => set("cycles", e.target.value as CouponFormState["cycles"])}>
                {(["any", "annual", "monthly"] as const).map((c) => <option key={c} value={c}>{t(`cycles.${c}`)}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t("fields.maxRedemptions")} hint={t("fields.maxRedemptionsHint")} error={fieldError("maxRedemptions")}>
            {(control) => <Input {...control} inputMode="numeric" value={form.maxRedemptions} onChange={(e) => set("maxRedemptions", e.target.value.replace(/\D/g, ""))} />}
          </Field>
          <Field label={t("fields.expiresOn")} hint={t("fields.expiresOnHint")} error={fieldError("expiresOn")}>
            {(control) => <Input {...control} type="date" value={form.expiresOn} onChange={(e) => set("expiresOn", e.target.value)} />}
          </Field>
        </div>
        <Toggle checked={form.active} onChange={(value) => set("active", value)} label={t("fields.active")} description={t("fields.activeHint")} />
        {error && <p role="alert" className="text-[13.5px] text-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" variant="accent" loading={saving}>{coupon ? t("save") : t("create")}</Button>
        </div>
      </form>
    </Modal>
  );
}
