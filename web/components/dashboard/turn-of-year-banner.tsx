"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { collectAll, companies as companiesApi } from "@/lib/api";
import type { Company } from "@/lib/types";

const CLOSED_FLAG = "turn-of-year-2027-dismissed";
/** Shown from 15/12/2026 to 31/01/2027 (dates in São Paulo); then it disappears by itself. */
const SHOW_FROM = "2026-12-15";
const SHOW_UNTIL = "2027-01-31";

export type TurnOfYearAudience = "regular" | "simples" | null;

/** Today in São Paulo, as YYYY-MM-DD. */
export function saoPauloDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * Which notice the account needs: "regular" when a company is in Lucro Presumido or Real (its NFS-e
 * needs the IBS/CBS rates of 2027), "simples" when the companies are only Simples or MEI, null outside
 * the window or without companies.
 */
export function turnOfYearAudience(list: Pick<Company, "taxRegime">[], today: string): TurnOfYearAudience {
  if (today < SHOW_FROM || today > SHOW_UNTIL || list.length === 0) return null;
  if (list.some((c) => c.taxRegime === "Lucro Presumido" || c.taxRegime === "Lucro Real")) return "regular";
  return list.some((c) => c.taxRegime === "Simples Nacional" || c.taxRegime === "MEI") ? "simples" : null;
}

function readDismissed(): boolean {
  try { return localStorage.getItem(CLOSED_FLAG) === "1"; } catch { return false; }
}

/** What changes on 01/01/2027 for the companies of the account. Closes for good; silent on any failure. */
export function TurnOfYearBanner({ environment }: { environment: string }) {
  const t = useTranslations("TurnOfYear");
  const [audience, setAudience] = useState<TurnOfYearAudience>(null);
  const [dismissed, setDismissed] = useState(readDismissed);

  useEffect(() => {
    if (dismissed) return;
    const abort = new AbortController();
    Promise.resolve()
      .then(() => collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, abort.signal), 5))
      .then((list) => { if (!abort.signal.aborted) setAudience(turnOfYearAudience(list, saoPauloDay())); })
      .catch(() => { /* No companies, no notice. */ });
    return () => abort.abort();
  }, [environment, dismissed]);

  if (!audience || dismissed) return null;
  const close = () => {
    try { localStorage.setItem(CLOSED_FLAG, "1"); } catch { /* private window: closes for this view only */ }
    setDismissed(true);
  };
  return (
    <div role="status" data-testid="turn-of-year-banner" className={`banner ${audience === "regular" ? "banner-warn" : "banner-info"} mb-6 flex items-start gap-2.5`}>
      <CalendarClock size={16} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <strong className="font-medium text-text">{t("title")}</strong>{" "}
        {t(audience)}{" "}
        <Link className="underline underline-offset-2" href="/app/companies">{t("link")}</Link>
      </div>
      <button type="button" onClick={close} aria-label={t("dismiss")} className="shrink-0 rounded p-0.5 text-text-3 hover:text-text">
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
