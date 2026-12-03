"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import { formatBrl, platformAdmin, type PlatformPaymentSettings, type PlatformPixKeyPayment, type StatementReview } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

/** Bigger files are not a month of statement: the API refuses them too. */
const MAX_STATEMENT_BYTES = 900_000;

function dateTime(value: string, locale: string): string {
  return new Date(value).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function statementDay(value: string, locale: string): string {
  const [y, m, d] = value.split("-");
  return locale === "pt" ? `${d}/${m}/${y}` : `${m}/${d}/${y}`;
}

/**
 * Admin → Cobrança → Pix na sua conta: a static QR on the admin's own key (Nubank or any bank
 * without a Pix API). Nothing confirms it by itself: the admin confirms each payment, by hand or
 * after importing the bank statement (OFX or CSV), and only then is the plan or the notes delivered.
 */
export function PixKeyCard({ settings, onSettings }: { settings: PlatformPaymentSettings; onSettings: (next: PlatformPaymentSettings) => void }) {
  const t = useTranslations("PaymentSettings.pixKey");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [enabled, setEnabled] = useState(settings.pixKey.enabled);
  const [key, setKey] = useState(settings.pixKey.key ?? "");
  const [name, setName] = useState(settings.pixKey.name ?? "");
  const [city, setCity] = useState(settings.pixKey.city ?? "");
  const [saving, setSaving] = useState(false);
  const [payments, setPayments] = useState<PlatformPixKeyPayment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [acting, setActing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ id: string; action: "confirm" | "reject" } | null>(null);
  const [review, setReview] = useState<StatementReview | null>(null);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const next = await platformAdmin.pixKeyPayments(controller.signal);
        if (controller.signal.aborted) return;
        setPayments(next); setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    };
    void load();
    return () => controller.abort();
  }, [version]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true); setMessage(null);
    try {
      const next = await platformAdmin.savePaymentSettings({ pixKeyEnabled: enabled, pixKey: key.trim(), pixKeyName: name.trim(), pixKeyCity: city.trim() });
      onSettings(next);
      setKey(next.pixKey.key ?? ""); setName(next.pixKey.name ?? ""); setCity(next.pixKey.city ?? "");
      setMessage({ kind: "ok", text: next.pixKey.enabled && !next.pixKey.ready ? t("savedIncomplete") : t("saved") });
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("saveError")) });
    } finally {
      setSaving(false);
    }
  }

  async function act(id: string, action: "confirm" | "reject", statementRef?: string): Promise<boolean> {
    setActing(id); setMessage(null);
    try {
      if (action === "confirm") await platformAdmin.confirmPixKey(id, statementRef);
      else await platformAdmin.rejectPixKey(id);
      return true;
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("actionError")) });
      return false;
    } finally {
      setActing(null);
    }
  }

  async function single(id: string, action: "confirm" | "reject") {
    if (await act(id, action)) {
      setMessage({ kind: "ok", text: action === "confirm" ? t("confirmed") : t("rejected") });
      setConfirming(null);
      setVersion((v) => v + 1);
    }
  }

  async function readStatement(file: File | undefined) {
    if (!file) return;
    setMessage(null); setReview(null);
    if (file.size > MAX_STATEMENT_BYTES) { setMessage({ kind: "error", text: t("statementTooBig") }); return; }
    setReading(true);
    try {
      setReview(await platformAdmin.reviewStatement(await file.text()));
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("statementError")) });
    } finally {
      setReading(false);
    }
  }

  const matched = review?.matches.filter((m): m is Extract<StatementReview["matches"][number], { status: "matched" }> => m.status === "matched") ?? [];
  const ambiguous = review?.matches.filter((m) => m.status === "ambiguous") ?? [];

  async function confirmMatched() {
    let done = 0;
    for (const match of matched) if (await act(match.paymentId, "confirm", match.credit.ref)) done++;
    setReview(null);
    setVersion((v) => v + 1);
    if (done > 0) setMessage({ kind: "ok", text: t("confirmedMany", { count: done }) });
  }

  const byId = new Map((payments ?? []).map((p) => [p.id, p]));
  const waiting = (payments ?? []).filter((p) => p.status === "pending" || p.status === "expired");
  const settled = (payments ?? []).filter((p) => p.status === "paid" || p.status === "cancelled");
  const what = (p: PlatformPixKeyPayment) => (p.kind === "avulso" ? t("notes", { count: p.units ?? 0 }) : t(p.cycle === "annual" ? "planAnnual" : "planMonthly", { plan: p.planSlug ?? "" }));
  const who = (p: PlatformPixKeyPayment | undefined) => (p ? <Link href={`/app/admin/users/${p.userId}`} className="text-accent underline-offset-2 hover:underline">{p.email ?? p.tenantId}</Link> : null);

  return (
    <Card className="flex flex-col gap-5 p-5" data-testid="pix-key-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-semibold text-text">{t("title")}</h2>
          <p className="text-sm text-text-3">{t("description")}</p>
        </div>
        <Badge variant={settings.pixKey.ready ? "accent" : "gray"}>{settings.pixKey.ready ? t("live") : t("off")}</Badge>
      </div>
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "banner banner-danger" : "banner banner-info"}>{message.text}</p>}

      <form noValidate onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
        <Toggle checked={enabled} onChange={setEnabled} label={t("enabled")} />
        <Field label={t("key")} hint={t("keyHint")}>
          {(control) => <Input {...control} autoComplete="off" spellCheck={false} maxLength={77} value={key} onChange={(event) => setKey(event.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("name")} hint={t("nameHint")}>
            {(control) => <Input {...control} autoComplete="off" maxLength={25} value={name} onChange={(event) => setName(event.target.value)} />}
          </Field>
          <Field label={t("city")} hint={t("cityHint")}>
            {(control) => <Input {...control} autoComplete="off" maxLength={15} value={city} onChange={(event) => setCity(event.target.value)} />}
          </Field>
        </div>
        <p className="text-sm text-text-3">{t("howItWorks")}</p>
        <div className="flex justify-end">
          <Button type="submit" loading={saving}>{t("save")}</Button>
        </div>
      </form>

      <div className="flex flex-col gap-3 border-t border-border pt-5">
        <h3 className="font-medium text-text">{t("statementTitle")}</h3>
        <p className="text-sm text-text-3">{t("statementHint")}</p>
        <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm text-text-2 hover:border-text-3">
          <input type="file" accept=".ofx,.csv,.txt,text/csv,application/x-ofx" className="sr-only" data-testid="statement-input" disabled={reading} onChange={(event) => { void readStatement(event.target.files?.[0]); event.target.value = ""; }} />
          {reading ? t("reading") : t("statementPick")}
        </label>
        {review && (
          <div className="flex flex-col gap-3 rounded-md border border-border p-4" data-testid="statement-review">
            <p className="text-sm text-text-2">{t("reviewSummary", { credits: review.credits, matched: matched.length, ambiguous: ambiguous.length })}</p>
            {matched.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {matched.map((m) => {
                  const p = byId.get(m.paymentId);
                  return (
                    <li key={m.paymentId} className="flex flex-wrap items-center gap-2 text-[13.5px]">
                      {who(p)}
                      <span className="text-text-2">{formatBrl(m.credit.amountCents, locale)}</span>
                      <span className="text-text-3">{statementDay(m.credit.date, locale)}</span>
                      {m.byTxid && <Badge variant="accent">{t("byTxid")}</Badge>}
                      {m.credit.description && <span className="truncate text-text-3">{m.credit.description}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
            {ambiguous.length > 0 && <p className="text-[12.5px] text-text-3">{t("ambiguousHint")}</p>}
            <div className="flex flex-wrap gap-2">
              <Button disabled={matched.length === 0 || acting !== null} loading={acting !== null} onClick={() => void confirmMatched()}>{t("confirmMatched", { count: matched.length })}</Button>
              <Button variant="secondary" disabled={acting !== null} onClick={() => setReview(null)}>{t("cancel")}</Button>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-5">
        <h3 className="font-medium text-text">{t("waitingTitle")}</h3>
        {failed && <p role="alert" className="banner banner-danger">{t("loadError")}</p>}
        {payments && waiting.length === 0 && <p className="text-[13.5px] text-text-3">{t("noWaiting")}</p>}
        {waiting.length > 0 && (
          <ul className="flex flex-col gap-2">
            {waiting.map((p) => (
              <li key={p.id} data-testid="pix-key-waiting" className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2 text-[13.5px]">
                <div className="flex flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {who(p)}
                    <span className="font-medium text-text">{formatBrl(p.amountCents, locale)}</span>
                    <span className="text-text-2">{what(p)}</span>
                  </div>
                  <span className="text-[12.5px] text-text-3">{t("createdAt", { date: dateTime(p.createdAt, locale), txid: p.txid })}</span>
                </div>
                {confirming?.id === p.id ? (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" disabled={acting !== null} onClick={() => setConfirming(null)}>{t("cancel")}</Button>
                    <Button size="sm" variant={confirming.action === "reject" ? "danger" : "accent"} loading={acting === p.id} onClick={() => void single(p.id, confirming.action)}>
                      {confirming.action === "confirm" ? t("confirmSure", { amount: formatBrl(p.amountCents, locale) }) : t("rejectSure")}
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" disabled={acting !== null} onClick={() => setConfirming({ id: p.id, action: "reject" })}>{t("reject")}</Button>
                    <Button size="sm" disabled={acting !== null} onClick={() => setConfirming({ id: p.id, action: "confirm" })}>{t("confirm")}</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {settled.length > 0 && (
          <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm text-text-2">{t("settledTitle", { count: settled.length })}</summary>
            <ul className="mt-2 flex flex-col gap-1.5">
              {settled.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                  {who(p)}
                  <span className="text-text-2">{formatBrl(p.amountCents, locale)}</span>
                  <Badge variant={p.status === "paid" ? "accent" : "gray"}>{t(p.status === "paid" ? "statusPaid" : "statusCancelled")}</Badge>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Card>
  );
}
