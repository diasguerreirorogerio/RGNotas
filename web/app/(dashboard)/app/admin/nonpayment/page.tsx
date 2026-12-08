"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useBillingEnabled } from "@/lib/deployment-config-context";
import { formatDate } from "@/lib/i18n-helpers";
import {
  formatBrl,
  NONPAYMENT_MAX_HOLD_DAYS,
  platformAdmin,
  type PlatformNonpayment,
  type PlatformNonpaymentAccount,
  type PlatformNonpaymentStage,
} from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

const REASON_MIN = 5;
const REASON_MAX = 500;

const STAGE_VARIANT: Record<PlatformNonpaymentStage, BadgeVariant> = {
  grace: "info",
  paused: "warn",
  warning: "danger",
  on_hold: "accent",
  suspended: "danger",
  overdue: "gray",
};

/** A São Paulo calendar day (YYYY-MM-DD) shown as a date, at noon so no time zone moves it. */
const day = (value: string, locale: string) => formatDate(`${value}T12:00:00-03:00`, locale);

type Action = { kind: "hold" | "resend"; account: PlatformNonpaymentAccount };

function ActionModal({ action, onClose, onDone }: { action: Action; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("Admin.nonpayment");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [days, setDays] = useState("7");
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [daysError, setDaysError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const email = action.account.email ?? t("noEmail");
  const hold = action.kind === "hold";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = reason.trim();
    const count = Number(days);
    const reasonOk = trimmed.length >= REASON_MIN && trimmed.length <= REASON_MAX;
    const daysOk = !hold || (Number.isInteger(count) && count >= 1 && count <= NONPAYMENT_MAX_HOLD_DAYS);
    setReasonError(reasonOk ? null : t("errorReason"));
    setDaysError(daysOk ? null : t("errorDays", { max: NONPAYMENT_MAX_HOLD_DAYS }));
    if (!reasonOk || !daysOk) return;
    setSubmitting(true);
    setError(null);
    try {
      if (hold) {
        const result = await platformAdmin.holdNonpayment(action.account.tenantId, { reason: trimmed, days: count });
        setDone(t(result.reactivated ? "holdDoneReactivated" : "holdDone", { date: day(result.holdUntil, locale) }));
      } else {
        await platformAdmin.resendNonpayment(action.account.tenantId, { reason: trimmed });
        setDone(t("resendDone", { email }));
      }
      onDone();
    } catch (cause) {
      setError(apiError(cause, t("errorGeneric")));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={hold ? t("holdTitle") : t("resendTitle")}>
      {done ? (
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm text-text">{done}</p>
          <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>{t("close")}</Button></div>
        </div>
      ) : (
        <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
          <p className="text-sm text-text-3">{hold ? t("holdDescription", { email }) : t("resendDescription", { email })}</p>
          {hold && (
            <Field label={t("days")} hint={t("daysHint", { max: NONPAYMENT_MAX_HOLD_DAYS })} error={daysError ?? undefined} required>
              {(control) => <Input {...control} type="number" inputMode="numeric" min={1} max={NONPAYMENT_MAX_HOLD_DAYS} value={days} onChange={(event) => setDays(event.target.value)} />}
            </Field>
          )}
          <Field label={t("reason")} hint={t("reasonHint")} error={reasonError ?? undefined} required>
            {(control) => <textarea {...control} className="field resize-y" rows={3} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} />}
          </Field>
          {error && <p role="alert" className="banner banner-danger">{error}</p>}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>{t("cancel")}</Button>
            <Button type="submit" loading={submitting}>{hold ? t("holdSubmit") : t("resendSubmit")}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Admin → Inadimplência: accounts behind on the plan, when the suspension comes, and what to do. */
export default function AdminNonpaymentPage() {
  const t = useTranslations("Admin.nonpayment");
  const tc = useTranslations("Admin.common");
  const locale = useLocale();
  const billingEnabled = useBillingEnabled();
  const [data, setData] = useState<PlatformNonpayment | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [action, setAction] = useState<Action | null>(null);

  useEffect(() => {
    if (!billingEnabled) return;
    const controller = new AbortController();
    platformAdmin.nonpayment(controller.signal).then(
      (next) => { setData(next); setFailed(false); },
      () => { if (!controller.signal.aborted) setFailed(true); },
    );
    return () => controller.abort();
  }, [billingEnabled, version]);

  const when = (a: PlatformNonpaymentAccount) => {
    if (a.stage === "suspended") return a.suspendedAt ? t("suspendedOn", { date: formatDate(a.suspendedAt, locale) }) : t("stage.suspended");
    if (a.stage === "on_hold" && a.holdUntil) return t("heldUntil", { date: day(a.holdUntil, locale) });
    if (a.suspendDate) return t("suspendsOn", { date: day(a.suspendDate, locale) });
    return t("noSuspension");
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("description")} />
      {!billingEnabled ? (
        <EmptyState title={t("billingOff")} />
      ) : failed ? (
        <EmptyState tone="danger" title={tc("loadFailed")} />
      ) : !data ? (
        <div role="status" aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-16" /><Skeleton className="h-40" />
        </div>
      ) : (
        <>
          <Card className="grid gap-4 p-5 sm:grid-cols-3">
            <div>
              <p className="text-[12.5px] text-text-3">{t("accounts")}</p>
              <p className="mt-0.5 text-[22px] font-semibold tabular-nums text-text">{data.accounts.length}{data.truncated ? "+" : ""}</p>
            </div>
            <div>
              <p className="text-[12.5px] text-text-3">{t("openAmount")}</p>
              <p className="mt-0.5 text-[22px] font-semibold tabular-nums text-text">{formatBrl(data.totalAmountCents, locale)}</p>
            </div>
            <p className="text-[13px] text-text-3 sm:self-center">
              {data.suspendDays > 0 ? t("rule", { grace: data.graceDays, days: data.suspendDays }) : t("ruleOff", { grace: data.graceDays })}
            </p>
          </Card>
          {data.accounts.length === 0 ? (
            <EmptyState title={t("empty")} />
          ) : (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-border">
                {data.accounts.map((a) => (
                  <li key={a.tenantId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4 text-[13.5px]">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/app/admin/users/${a.userId}`} className="truncate font-medium text-text underline-offset-2 hover:underline">
                          {a.email ?? t("noEmail")}
                        </Link>
                        <Badge variant={STAGE_VARIANT[a.stage]}>{t(`stage.${a.stage}`)}</Badge>
                      </div>
                      <p className="mt-1 text-text-3">
                        {[
                          a.planName ?? a.plan ?? "—",
                          a.paidUntil ? t("dueOn", { date: formatDate(a.paidUntil, locale) }) : null,
                          t("daysLate", { count: a.daysLate }),
                          a.amountCents !== null ? formatBrl(a.amountCents, locale) : null,
                        ].filter(Boolean).join(" · ")}
                      </p>
                      <p className="text-text-3">{when(a)}</p>
                    </div>
                    <div className="flex flex-none gap-2">
                      <Button variant="secondary" onClick={() => setAction({ kind: "hold", account: a })}>{t("holdButton")}</Button>
                      <Button variant="secondary" onClick={() => setAction({ kind: "resend", account: a })} disabled={!a.email}>{t("resendButton")}</Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {data.truncated && <p className="text-[13px] text-text-3">{t("truncated")}</p>}
        </>
      )}
      {action && (
        <ActionModal
          key={`${action.kind}:${action.account.tenantId}`}
          action={action}
          onClose={() => setAction(null)}
          onDone={() => setVersion((v) => v + 1)}
        />
      )}
    </div>
  );
}
