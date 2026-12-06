"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import { platformAdmin, type PlatformPaymentSettings } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

/** "7, 1" as the API wants it; nothing typed goes back to the default. */
function daysText(days: number[]): string {
  return days.length ? days.join(", ") : "0";
}

/**
 * Admin → Cobrança → Faturas de renovação: the e-mail with the invoice in PDF that each subscriber
 * gets before the due date (the days chosen here), on the day, the day after and on the last day of
 * the grace. The grace is how long a paid plan keeps working after the due date; still unpaid, the
 * account is suspended some days later (0 = never) and comes back by itself once paid.
 */
export function RenewalNoticesCard({ settings, onSettings }: { settings: PlatformPaymentSettings; onSettings: (next: PlatformPaymentSettings) => void }) {
  const t = useTranslations("PaymentSettings.renewalNotices");
  const apiError = useApiErrorText();
  const current = settings.renewalNotices;
  const [enabled, setEnabled] = useState(current.enabled);
  const [days, setDays] = useState(daysText(current.days));
  const [grace, setGrace] = useState(String(current.graceDays));
  const [suspend, setSuspend] = useState(String(current.suspendDays));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const graceNumber = Number(grace);
  const graceValid = /^\d{1,2}$/.test(grace.trim()) && graceNumber >= 0 && graceNumber <= 30;
  const suspendNumber = Number(suspend);
  const suspendValid = /^\d{1,2}$/.test(suspend.trim()) && suspendNumber >= 0 && suspendNumber <= 90;
  const daysValid = days.trim() === "" || /^\d{1,2}(\s*,\s*\d{1,2}){0,4}$/.test(days.trim());

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!graceValid || !daysValid || !suspendValid) {
      setMessage({ kind: "error", text: !daysValid ? t("daysInvalid") : !graceValid ? t("graceInvalid") : t("suspendInvalid") });
      return;
    }
    setSaving(true); setMessage(null);
    try {
      const next = await platformAdmin.savePaymentSettings({ renewalNoticesEnabled: enabled, renewalNoticeDays: days.trim(), paymentGraceDays: graceNumber, nonpaymentSuspendDays: suspendNumber });
      onSettings(next);
      setDays(daysText(next.renewalNotices.days)); setGrace(String(next.renewalNotices.graceDays)); setSuspend(String(next.renewalNotices.suspendDays));
      setMessage({ kind: "ok", text: t("saved") });
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("saveError")) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="flex flex-col gap-5 p-5" data-testid="renewal-notices-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-semibold text-text">{t("title")}</h2>
          <p className="text-sm text-text-3">{t("description")}</p>
        </div>
        <Badge variant={current.enabled ? "accent" : "gray"}>{current.enabled ? t("on") : t("off")}</Badge>
      </div>
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "banner banner-danger" : "banner banner-info"}>{message.text}</p>}
      <form noValidate onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
        <Toggle checked={enabled} onChange={setEnabled} label={t("enabled")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("days")} hint={t("daysHint")}>
            {(control) => <Input {...control} inputMode="numeric" autoComplete="off" maxLength={20} value={days} onChange={(event) => setDays(event.target.value)} />}
          </Field>
          <Field label={t("grace")} hint={t("graceHint")}>
            {(control) => <Input {...control} inputMode="numeric" autoComplete="off" maxLength={2} value={grace} onChange={(event) => setGrace(event.target.value)} />}
          </Field>
          <Field label={t("suspend")} hint={t("suspendHint")}>
            {(control) => <Input {...control} inputMode="numeric" autoComplete="off" maxLength={2} value={suspend} onChange={(event) => setSuspend(event.target.value)} />}
          </Field>
        </div>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-text-3">
          <li>{t("howManual")}</li>
          <li>{t("howAutomatic")}</li>
          <li>{t("howSuspend")}</li>
          <li>{t("howReceipt")}</li>
          <li>{t("howIssuer")}</li>
        </ul>
        <div className="flex justify-end">
          <Button type="submit" loading={saving}>{t("save")}</Button>
        </div>
      </form>
    </Card>
  );
}
