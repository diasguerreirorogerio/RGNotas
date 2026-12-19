"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fiscalEvents, purchaseNotes } from "@/lib/api";
import type { FiscalEventsHealth, ReadingHealth } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** NSUs between the last one read and the last one the SEFAZ has (15 digits each). */
function behind(reading: ReadingHealth): number {
  const gap = Number(reading.maxNsu) - Number(reading.lastNsu);
  return Number.isFinite(gap) && gap > 0 ? gap : 0;
}

/**
 * Saúde da busca: where each reading of the company stands (purchase notes, freight CT-e, NFS-e
 * portal), the kept NSUs with gaps and the certificate. A gap can be read again, one NSU at a time,
 * within the 20 queries per hour the SEFAZ allows. Reading this card asks the SEFAZ nothing.
 */
export function SearchHealth({ companyId, canChange }: { companyId: string; canChange: boolean }) {
  const t = useTranslations("FiscalEvents.health");
  const apiError = useApiErrorText();
  const locale = useLocale();
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const time = (value: string) => new Intl.DateTimeFormat(tag, { dateStyle: "short", timeStyle: "short" }).format(new Date(value));

  const [health, setHealth] = useState<FiscalEventsHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recovering, setRecovering] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const answer = await fiscalEvents.health(companyId, signal);
      if (!signal?.aborted) { setHealth(answer); setError(null); }
    } catch (cause) { if (!signal?.aborted) setError(apiError(cause, t("loadFailed"))); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  useEffect(() => {
    const controller = new AbortController();
    // Loads on mount and on each change of company; the state is set after the answer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function recover(nsu: string) {
    setRecovering(nsu);
    setError(null);
    setNotice(null);
    try {
      const outcome = await purchaseNotes.recoverNsu(companyId, nsu);
      if (outcome.result === "documents") setNotice(outcome.kept > 0 ? t("recover.kept", { nsu: Number(nsu), count: outcome.kept }) : t("recover.ignored", { nsu: Number(nsu) }));
      else if (outcome.result === "empty") setNotice(t("recover.empty", { nsu: Number(nsu) }));
      else setNotice(t("recover.refused", { reason: outcome.message ?? "" }));
      await load();
    } catch (cause) { setError(apiError(cause, t("recover.failed"))); }
    finally { setRecovering(null); }
  }

  if (!health && !error) return null;

  const result = (reading: ReadingHealth) => {
    if (reading.nextAllowedAt && new Date(reading.nextAllowedAt) > new Date()) {
      const blocked = reading.lastResult === "throttled" || reading.lastResult === "rejected";
      return <Badge variant={blocked ? "danger" : "gray"}>{t(blocked ? "blocked" : "waiting", { time: time(reading.nextAllowedAt) })}</Badge>;
    }
    if (reading.lastResult === "unavailable") return <Badge variant="warn">{t("unavailable")}</Badge>;
    return <Badge variant="gray">{t("ok")}</Badge>;
  };

  const readingLine = (label: string, reading: ReadingHealth | null) => (
    <li className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text">{label}</span>
        {reading ? result(reading) : <Badge variant="gray">{t("never")}</Badge>}
      </span>
      {reading && (
        <span className="text-text-3">
          {reading.lastSyncedAt ? t("last", { time: time(reading.lastSyncedAt) }) : t("neverRead")}
          {" · "}{t(reading.autoSync ? "autoOn" : "autoOff")}
          {behind(reading) > 0 && <>{" · "}{t("behind", { count: behind(reading) })}</>}
          {reading.lastMessage && (reading.lastResult === "rejected" || reading.lastResult === "throttled") && <>{" · "}{reading.lastMessage}</>}
        </span>
      )}
    </li>
  );

  const certificate = health?.certificate;
  const missing = health?.purchaseNotes?.missingNsus ?? [];

  return (
    <Card className="flex flex-col gap-3 p-4 text-[13px]">
      <h2 className="text-[15px] font-semibold text-text">{t("title")}</h2>
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {notice && <p role="status" className="banner banner-ok">{notice}</p>}
      {health && (
        <ul className="flex flex-col gap-3">
          {readingLine(t("purchaseNotes"), health.purchaseNotes)}
          {readingLine(t("freight"), health.freight)}
          <li className="flex flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-text">{t("portal")}</span>
              {health.portal ? (health.portal.failures > 0 ? <Badge variant="warn">{t("failures", { count: health.portal.failures })}</Badge> : <Badge variant="gray">{t("ok")}</Badge>) : <Badge variant="gray">{t("never")}</Badge>}
            </span>
            {health.portal?.lastRunAt && <span className="text-text-3">{t("last", { time: time(health.portal.lastRunAt) })}</span>}
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-text">{t("certificate")}</span>
            {certificate ? (
              certificate.daysLeft < 0 ? <Badge variant="danger">{t("expired")}</Badge>
                : <Badge variant={certificate.daysLeft <= 15 ? "warn" : "gray"}>{t("daysLeft", { count: certificate.daysLeft })}</Badge>
            ) : <Badge variant="danger">{t("noCertificate")}</Badge>}
          </li>
        </ul>
      )}
      {missing.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-text-2">{t("gaps", { count: health?.purchaseNotes?.missingCount ?? missing.length })}</span>
          <span className="flex flex-wrap gap-2">
            {missing.map((nsu) => (
              <span key={nsu} className="flex items-center gap-1 rounded border border-border px-2 py-1 tabular-nums">
                {Number(nsu)}
                {canChange && <Button variant="ghost" className="px-1" loading={recovering === nsu} disabled={recovering !== null} onClick={() => void recover(nsu)} aria-label={t("recover.button", { nsu: Number(nsu) })}>{t("recover.short")}</Button>}
              </span>
            ))}
          </span>
        </div>
      )}
    </Card>
  );
}
