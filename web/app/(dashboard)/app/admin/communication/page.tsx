"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { useBillingEnabled } from "@/lib/deployment-config-context";
import { BROADCAST_SEGMENTS, platformAdmin, type BroadcastSegment, type PlatformCommunicationSettings } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

/** ISO instant → the value of a datetime-local input, in the browser's time. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <Card className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-[15px] font-semibold text-text">{title}</h2>
          <p className="mt-1 text-[13px] text-text-3">{description}</p>
        </div>
        {children}
      </Card>
    </section>
  );
}

function BannerForm({ settings, onSaved }: { settings: PlatformCommunicationSettings; onSaved: (s: PlatformCommunicationSettings) => void }) {
  const t = useTranslations("Admin.communication");
  const apiError = useApiErrorText();
  const [message, setMessage] = useState(settings.banner.message ?? "");
  const [level, setLevel] = useState(settings.banner.level);
  const [until, setUntil] = useState(toLocalInput(settings.banner.until));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(remove = false) {
    setSaving(true); setFeedback(null);
    try {
      const saved = await platformAdmin.saveCommunication({
        banner: remove
          ? { message: null, level: "info", until: null }
          : { message: message.trim() || null, level, until: until ? new Date(until).toISOString() : null },
      });
      if (remove) { setMessage(""); setLevel("info"); setUntil(""); }
      onSaved(saved);
      setFeedback({ ok: true, text: remove ? t("banner.removed") : t("saved") });
    } catch (cause) { setFeedback({ ok: false, text: apiError(cause, t("saveFailed")) }); }
    finally { setSaving(false); }
  }

  return (
    <Section title={t("banner.title")} description={t("banner.description")}>
      <label className="flex flex-col gap-1 text-[13px]">
        <span className="text-text-3">{t("banner.message")}</span>
        <textarea className="field min-h-[72px]" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("banner.placeholder")} />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-[13px]">
          <span className="text-text-3">{t("banner.level")}</span>
          <select className="field w-[200px]" value={level} onChange={(e) => setLevel(e.target.value as "info" | "warning")}>
            <option value="info">{t("banner.levels.info")}</option>
            <option value="warning">{t("banner.levels.warning")}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px]">
          <span className="text-text-3">{t("banner.until")}</span>
          <input type="datetime-local" className="field w-[240px]" value={until} onChange={(e) => setUntil(e.target.value)} />
        </label>
      </div>
      {feedback && <p role={feedback.ok ? "status" : "alert"} className={`text-[13px] ${feedback.ok ? "text-text-2" : "text-danger"}`}>{feedback.text}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="sm" loading={saving} disabled={!message.trim()} onClick={() => void save()}>{t("banner.publish")}</Button>
        {settings.banner.message && <Button variant="secondary" size="sm" disabled={saving} onClick={() => void save(true)}>{t("banner.remove")}</Button>}
      </div>
    </Section>
  );
}

function MaintenanceForm({ settings, onSaved }: { settings: PlatformCommunicationSettings; onSaved: (s: PlatformCommunicationSettings) => void }) {
  const t = useTranslations("Admin.communication");
  const apiError = useApiErrorText();
  const enabled = settings.maintenance.enabled;
  const [message, setMessage] = useState(settings.maintenance.message ?? "");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(next: boolean) {
    setSaving(true); setError(null);
    try {
      onSaved(await platformAdmin.saveCommunication({ maintenance: { enabled: next, message: message.trim() || null } }));
      setConfirming(false);
    } catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  return (
    <Section title={t("maintenance.title")} description={t("maintenance.description")}>
      <p role="status" className={`banner ${enabled ? "banner-warn" : "banner-ok"}`}>{enabled ? t("maintenance.on") : t("maintenance.off")}</p>
      <label className="flex flex-col gap-1 text-[13px]">
        <span className="text-text-3">{t("maintenance.message")}</span>
        <textarea className="field min-h-[64px]" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("maintenance.placeholder")} />
      </label>
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      {enabled ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="sm" loading={saving} onClick={() => void save(false)}>{t("maintenance.turnOff")}</Button>
          <Button variant="secondary" size="sm" disabled={saving} onClick={() => void save(true)}>{t("maintenance.updateMessage")}</Button>
        </div>
      ) : confirming ? (
        <div className="flex flex-col gap-2 rounded-[10px] border border-border p-3">
          <p className="text-[13px] text-text-2">{t("maintenance.confirm")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" size="sm" loading={saving} onClick={() => void save(true)}>{t("maintenance.confirmOn")}</Button>
            <Button variant="secondary" size="sm" disabled={saving} onClick={() => setConfirming(false)}>{t("cancel")}</Button>
          </div>
        </div>
      ) : (
        <div><Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>{t("maintenance.turnOn")}</Button></div>
      )}
    </Section>
  );
}

function BroadcastForm() {
  const t = useTranslations("Admin.communication");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const billing = useBillingEnabled();
  const segments = BROADCAST_SEGMENTS.filter((s) => billing || s === "all");
  const [segment, setSegment] = useState<BroadcastSegment>("all");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  /** The preview belongs to one segment: changing it asks again. */
  const [preview, setPreview] = useState<{ segment: BroadcastSegment; recipients: number; tooMany: boolean } | null>(null);
  const [busy, setBusy] = useState<"preview" | "send" | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const number = (n: number) => new Intl.NumberFormat(locale).format(n);
  const ready = subject.trim().length >= 3 && body.trim().length >= 10;
  const current = preview && preview.segment === segment ? preview : null;

  async function check() {
    setBusy("preview"); setFeedback(null);
    try { setPreview({ segment, ...(await platformAdmin.broadcastPreview(segment)) }); }
    catch (cause) { setFeedback({ ok: false, text: apiError(cause, t("broadcast.failed")) }); }
    finally { setBusy(null); }
  }

  async function send() {
    if (!current) return;
    setBusy("send"); setFeedback(null);
    try {
      const { sent } = await platformAdmin.broadcast({ segment, subject: subject.trim(), body: body.trim(), expectedRecipients: current.recipients });
      setFeedback({ ok: true, text: t("broadcast.sent", { count: sent }) });
      setSubject(""); setBody(""); setPreview(null);
    } catch (cause) {
      setPreview(null);
      setFeedback({ ok: false, text: apiError(cause, t("broadcast.failed")) });
    } finally { setBusy(null); }
  }

  return (
    <Section title={t("broadcast.title")} description={t("broadcast.description")}>
      <label className="flex flex-col gap-1 text-[13px]">
        <span className="text-text-3">{t("broadcast.segment")}</span>
        <select className="field w-full sm:w-[280px]" value={segment} onChange={(e) => setSegment(e.target.value as BroadcastSegment)}>
          {segments.map((s) => <option key={s} value={s}>{t(`broadcast.segments.${s}`)}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-[13px]">
        <span className="text-text-3">{t("broadcast.subject")}</span>
        <input className="field" maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-[13px]">
        <span className="text-text-3">{t("broadcast.body")}</span>
        <textarea className="field min-h-[160px]" maxLength={10000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t("broadcast.bodyHint")} />
      </label>
      {current && (
        <p role="status" className="text-[13.5px] text-text-2">
          {current.tooMany ? t("broadcast.tooMany", { count: number(current.recipients) }) : current.recipients === 0 ? t("broadcast.recipientsNone") : t("broadcast.recipients", { count: current.recipients })}
        </p>
      )}
      {feedback && <p role={feedback.ok ? "status" : "alert"} className={`text-[13px] ${feedback.ok ? "text-text-2" : "text-danger"}`}>{feedback.text}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" loading={busy === "preview"} disabled={busy !== null} onClick={() => void check()}>{t("broadcast.preview")}</Button>
        {current && !current.tooMany && current.recipients > 0 && (
          <Button variant="primary" size="sm" loading={busy === "send"} disabled={!ready || busy !== null} onClick={() => void send()}>
            {t("broadcast.send", { count: current.recipients })}
          </Button>
        )}
      </div>
    </Section>
  );
}

/** Admin → Comunicação: dashboard banner, maintenance mode and e-mail to a group of customers. */
export default function AdminCommunicationPage() {
  const t = useTranslations("Admin.communication");
  const tc = useTranslations("Admin.common");
  const apiError = useApiErrorText();
  const [settings, setSettings] = useState<PlatformCommunicationSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    platformAdmin.communication(controller.signal)
      .then((value) => { setSettings(value); setError(null); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(apiError(cause, tc("loadFailed"))); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex max-w-[860px] flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {settings && (
        <>
          <BannerForm settings={settings} onSaved={setSettings} />
          <MaintenanceForm settings={settings} onSaved={setSettings} />
        </>
      )}
      <BroadcastForm />
    </div>
  );
}
