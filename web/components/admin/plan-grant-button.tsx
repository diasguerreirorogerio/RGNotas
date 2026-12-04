"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ApiError } from "@/lib/api";
import { useBillingEnabled } from "@/lib/deployment-config-context";
import { platformAdmin, type PlanGrantSlug, type PlatformPlan } from "@/lib/platform-admin";
import { formatDate } from "@/lib/i18n-helpers";
import { useApiErrorText } from "@/lib/use-api-error";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";

const REASON_MIN = 5;
const REASON_MAX = 500;

type Step = "form" | "confirm" | "done";

interface PlanGrantButtonProps {
  tenantId: string;
  email: string;
  /** Current grant of the workspace; null when it has none. */
  complimentary: { since: string; until: string | null } | null;
  onChanged: () => void;
}

/** Last instant of a calendar day in Brasília (the API takes ISO 8601). */
const endOfDay = (day: string) => `${day}T23:59:59-03:00`;
const today = () => new Date().toISOString().slice(0, 10);

/** Platform-admin action: puts a workspace on a paid plan without a charge, or takes it back to Free. */
export function PlanGrantButton({ tenantId, email, complimentary, onChanged }: PlanGrantButtonProps) {
  const t = useTranslations("Admin.planGrant");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const billingEnabled = useBillingEnabled();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"grant" | "revoke">("grant");
  const [step, setStep] = useState<Step>("form");
  const [plan, setPlan] = useState<PlanGrantSlug>("");
  const [plans, setPlans] = useState<PlatformPlan[] | null>(null);
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [untilError, setUntilError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!billingEnabled) return null;

  function openModal(next: "grant" | "revoke") {
    setMode(next); setStep("form"); setUntil(""); setReason("");
    setReasonError(null); setUntilError(null); setError(null);
    setOpen(true);
    if (next === "grant")
      void platformAdmin.plans().then((list) => {
        // Any priced plan, also one off sale: a grant is the admin's choice.
        const priced = list.filter((p) => p.monthlyPriceCents !== null);
        setPlans(priced);
        setPlan((current) => (priced.some((p) => p.slug === current) ? current : (priced.find((p) => p.featured) ?? priced[0])?.slug ?? ""));
      }, () => setPlans([]));
  }

  const trimmedReason = reason.trim();
  const reasonValid = trimmedReason.length >= REASON_MIN && trimmedReason.length <= REASON_MAX;
  const untilValid = until === "" || until > today();

  function review(event: React.FormEvent) {
    event.preventDefault();
    setReasonError(reasonValid ? null : t("errorReason"));
    setUntilError(mode === "revoke" || untilValid ? null : t("errorUntil"));
    if (mode === "grant" && !plan) { setError(t("errorGeneric")); return; }
    if (reasonValid && (mode === "revoke" || untilValid)) { setError(null); setStep("confirm"); }
  }

  async function send() {
    if (submitting) return;
    setSubmitting(true); setError(null);
    try {
      if (mode === "grant") await platformAdmin.grantPlan(tenantId, { planSlug: plan, reason: trimmedReason, until: until ? endOfDay(until) : null });
      else await platformAdmin.revokePlan(tenantId, { reason: trimmedReason });
      setStep("done");
      onChanged();
    } catch (cause) {
      setError(apiError(cause, cause instanceof ApiError && cause.status === 404 ? t("errorNotFound") : t("errorGeneric")));
    } finally {
      setSubmitting(false);
    }
  }

  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US");
  const label = (p: PlatformPlan) => t("planOption", { name: p.name, count: nf.format(p.allowance) });
  const selected = plans?.find((p) => p.slug === plan);
  const planName = selected ? label(selected) : plan;
  const title = mode === "grant" ? t("title") : t("revokeTitle");

  return (
    <>
      <Button variant="secondary" onClick={() => openModal("grant")}>{complimentary ? t("changeButton") : t("title")}</Button>
      {complimentary && <Button variant="secondary" onClick={() => openModal("revoke")}>{t("revokeTitle")}</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={title}>
        {step === "form" && (
          <form noValidate onSubmit={review} className="flex flex-col gap-4">
            <p className="text-sm text-text-3">{mode === "grant" ? t("description") : t("revokeDescription")}</p>
            {mode === "grant" && (
              <>
                <Field label={t("plan")} required>
                  {(control) => (
                    <Select {...control} value={plan} disabled={!plans} onChange={(event) => setPlan(event.target.value)}>
                      {(plans ?? []).map((p) => <option key={p.slug} value={p.slug}>{label(p)}</option>)}
                    </Select>
                  )}
                </Field>
                <Field label={t("until")} hint={t("untilHint")} error={untilError ?? undefined}>
                  {(control) => <Input {...control} type="date" min={today()} value={until} onChange={(event) => setUntil(event.target.value)} />}
                </Field>
              </>
            )}
            <Field label={t("reason")} hint={t("reasonHint")} error={reasonError ?? undefined} required>
              {(control) => <textarea {...control} className="field resize-y" rows={3} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} />}
            </Field>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setOpen(false)}>{t("cancel")}</Button>
              <Button type="submit">{t("review")}</Button>
            </div>
          </form>
        )}
        {step === "confirm" && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-text">
              {mode === "revoke"
                ? t("confirmRevoke", { email })
                : until
                  ? t("confirmUntil", { plan: planName, email, date: formatDate(endOfDay(until), locale) })
                  : t("confirm", { plan: planName, email })}
            </p>
            {error && <p role="alert" className="banner banner-danger">{error}</p>}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => { setError(null); setStep("form"); }} disabled={submitting}>{t("back")}</Button>
              <Button loading={submitting} onClick={() => void send()}>{submitting ? t("submitting") : mode === "grant" ? t("submit") : t("submitRevoke")}</Button>
            </div>
          </div>
        )}
        {step === "done" && <p role="status" className="text-sm text-text">{mode === "grant" ? t("success", { plan: planName }) : t("successRevoke")}</p>}
      </Modal>
    </>
  );
}
