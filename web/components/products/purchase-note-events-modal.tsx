"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { purchaseNotes } from "@/lib/api";
import { saveBlob } from "@/lib/download";
import type { PurchaseNote, PurchaseNoteEvent } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/**
 * The events the SEFAZ distributed for one purchase note (cancelamento, carta de correção,
 * comprovante de entrega...), oldest first, each with its XML. Reading them sends nothing anywhere.
 */
export function PurchaseNoteEventsModal({ companyId, note, onClose }: {
  companyId: string;
  note: PurchaseNote;
  onClose: () => void;
}) {
  const t = useTranslations("Products.purchases.events");
  const apiError = useApiErrorText();
  const locale = useLocale();
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const when = (value: string | null) => (value ? new Intl.DateTimeFormat(tag, { dateStyle: "short", timeStyle: "short" }).format(new Date(value)) : "—");
  const [events, setEvents] = useState<PurchaseNoteEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    purchaseNotes.events(companyId, note.id, controller.signal)
      .then((list) => { if (!controller.signal.aborted) setEvents(list); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setEvents([]); setError(apiError(cause, t("failed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, note.id]);

  async function download(event: PurchaseNoteEvent) {
    setError(null);
    try { saveBlob(await purchaseNotes.eventXml(companyId, event.id), `${event.accessKey}-${event.eventType}-${event.sequence}.xml`); }
    catch (cause) { setError(apiError(cause, t("failed"))); }
  }

  return (
    <Modal open onClose={onClose} title={t("title", { issuer: note.issuerName })}>
      <div className="flex flex-col gap-3">
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        {events === null ? <p className="text-sm text-text-3">{t("loading")}</p> : events.length === 0 ? (
          <p className="text-sm text-text-3">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {events.map((event) => (
              <li key={event.id} className="flex flex-col gap-1 border-b border-border pb-3 text-sm last:border-b-0">
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium text-text">{event.description} <span className="text-text-3">({event.eventType}{event.sequence > 1 ? ` · ${event.sequence}` : ""})</span></span>
                  <span className="text-[13px] tabular-nums text-text-3">{when(event.occurredAt)}</span>
                </span>
                {event.detail && <span className="whitespace-pre-wrap text-text-2">{event.detail}</span>}
                <span className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-text-3">
                  <span>{event.protocol ? t("protocol", { protocol: event.protocol }) : t("noProtocol")}{event.full ? "" : ` · ${t("summaryOnly")}`}</span>
                  <Button variant="ghost" onClick={() => void download(event)} aria-label={t("downloadFor", { event: event.description })}>{t("download")}</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>{t("close")}</Button></div>
      </div>
    </Modal>
  );
}
