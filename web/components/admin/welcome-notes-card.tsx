"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { platformAdmin, type PlatformPaymentSettings } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

/**
 * Admin → Cobrança → Notas grátis no cadastro: how many notes a new account gets once, at sign-up
 * (0 = none). Accounts that already exist keep their balance.
 */
export function WelcomeNotesCard({ settings, onSettings }: { settings: PlatformPaymentSettings; onSettings: (next: PlatformPaymentSettings) => void }) {
  const t = useTranslations("PaymentSettings.welcomeNotes");
  const apiError = useApiErrorText();
  const [notes, setNotes] = useState(String(settings.welcomeFreeNotes));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const value = Number(notes);
  const valid = /^\d{1,3}$/.test(notes.trim()) && value >= 0 && value <= 100;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!valid) {
      setMessage({ kind: "error", text: t("invalid") });
      return;
    }
    setSaving(true); setMessage(null);
    try {
      const next = await platformAdmin.savePaymentSettings({ welcomeFreeNotes: value });
      onSettings(next);
      setNotes(String(next.welcomeFreeNotes));
      setMessage({ kind: "ok", text: t("saved") });
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("saveError")) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="flex flex-col gap-5 p-5" data-testid="welcome-notes-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-semibold text-text">{t("title")}</h2>
          <p className="text-sm text-text-3">{t("description")}</p>
        </div>
        <Badge variant={settings.welcomeFreeNotes > 0 ? "accent" : "gray"}>
          {settings.welcomeFreeNotes > 0 ? t("on", { count: settings.welcomeFreeNotes }) : t("off")}
        </Badge>
      </div>
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "banner banner-danger" : "banner banner-info"}>{message.text}</p>}
      <form noValidate onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
        <Field label={t("label")} hint={t("hint")}>
          {(control) => <Input {...control} inputMode="numeric" autoComplete="off" maxLength={3} value={notes} onChange={(event) => setNotes(event.target.value)} />}
        </Field>
        <div className="flex justify-end">
          <Button type="submit" loading={saving}>{t("save")}</Button>
        </div>
      </form>
    </Card>
  );
}
