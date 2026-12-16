"use client";
import { useEffect, useState, type ReactNode } from "react";
import { CloudOff } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { fiscalPortal, type FiscalPortalStatus, type SefazOutage } from "@/lib/api";

const POLL_MS = 60_000;

/** The time of day, plus the date when the outage did not start today. */
export function formatSince(date: Date, tag: string, now: Date = new Date()): string {
  const time = date.toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return time;
  return `${date.toLocaleDateString(tag, { day: "2-digit", month: "2-digit" })} ${time}`;
}

/** "GO", or "SVRS (AC, AL)" when the authority serves the UFs of the account from another state. */
export function sefazPlace(outage: Pick<SefazOutage, "authorizer" | "ufs">): string {
  return outage.ufs.length === 1 && outage.ufs[0] === outage.authorizer
    ? outage.authorizer
    : `${outage.authorizer} (${outage.ufs.join(", ")})`;
}

/**
 * Says when the national NFS-e portal, or the SEFAZ of the account's UFs, stopped answering, so
 * waiting invoices do not look stuck. Silent when all answer or the status cannot be read.
 */
export function PortalStatusBanner({
  environment,
  nfse = true,
  nfe = false,
}: {
  environment: string;
  nfse?: boolean;
  nfe?: boolean;
}) {
  const t = useTranslations("PortalStatus");
  const locale = useLocale();
  const [status, setStatus] = useState<FiscalPortalStatus | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const next = await fiscalPortal.status(abort.signal);
        if (!abort.signal.aborted) setStatus(next);
      } catch {
        // A failed read says nothing about the portal: keep the last known state.
      }
      if (!abort.signal.aborted) timer = setTimeout(() => void load(), POLL_MS);
    };
    void load();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [environment]);

  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const sefaz = nfe ? (status?.sefaz ?? []) : [];
  const sefazBanners = sefaz.map((outage) => {
    const kind = outage.model === 65 ? "NFC-e" : "NF-e";
    const place = sefazPlace(outage);
    const title = outage.since
      ? t("sefazTitleSince", {
          place,
          kind,
          time: formatSince(new Date(outage.since), tag),
        })
      : t("sefazTitle", { place, kind });
    return (
      <p
        key={outage.authority}
        role="status"
        className="banner banner-warn mb-6 flex items-start gap-2.5"
        data-testid="sefaz-outage"
      >
        <CloudOff size={16} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          <strong className="font-medium text-text">{title}</strong>{" "}
          {outage.model === 65 ? t("sefazBodyNfce") : t("sefazBodyNfe")}
        </span>
      </p>
    );
  });

  let main: ReactNode = null;
  if (status?.connection?.ourSide)
    main = (
      <p role="status" className="banner banner-warn mb-6 flex items-start gap-2.5">
        <CloudOff size={16} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          <strong className="font-medium text-text">{t("ourSideTitle")}</strong> {t("ourSideBody")}
        </span>
      </p>
    );
  else if (nfse && status && !status.available) {
    const since = status.since ? formatSince(new Date(status.since), tag) : null;
    main = (
      <p role="status" className="banner banner-warn mb-6 flex items-start gap-2.5">
        <CloudOff size={16} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          <strong className="font-medium text-text">
            {since ? t("titleSince", { time: since }) : t("title")}
          </strong>{" "}
          {t("body")}
        </span>
      </p>
    );
  }
  if (!main && sefazBanners.length === 0) return null;
  return (
    <>
      {main}
      {/* When the trouble is on our side, every authority looks down: the one banner says it all. */}
      {!status?.connection?.ourSide && sefazBanners}
    </>
  );
}
