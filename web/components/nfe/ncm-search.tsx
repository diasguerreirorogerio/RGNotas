"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { maskNcm } from "@/lib/nfe-form";
import { brDay, ncm, type NcmCheck, type NcmEntry } from "@/lib/ncm";

const NCM_LOOKUP = "https://portalunico.siscomex.gov.br/classif/#/sumario?perfil=publico";

interface NcmSearchProps {
  /** The NCM typed (digits). */
  code: string;
  /** What the product is, to search the NCM by it. */
  description: string;
  onPick: (code: string) => void;
}

/**
 * Below the NCM field: searches the NCM table by the description of the product and warns when the
 * NCM typed is not in the table or no longer valid. Without the table installed, only the link to the
 * Siscomex is shown, as before.
 */
export function NcmSearch({ code, description, onPick }: NcmSearchProps) {
  const t = useTranslations("Nfe.form.items.ncmSearch");
  const ti = useTranslations("Nfe.form.items");
  const [results, setResults] = useState<NcmEntry[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The last answer, for the code it was asked for: a code that changed shows nothing until its own answer comes. */
  const [checked, setChecked] = useState<{ code: string; result: NcmCheck | null } | null>(null);
  const check = /^\d{8}$/.test(code) && checked?.code === code ? checked.result : null;

  useEffect(() => {
    if (!/^\d{8}$/.test(code)) return;
    const controller = new AbortController();
    ncm.check(code, controller.signal).then((result) => { if (!controller.signal.aborted) setChecked({ code, result }); }).catch(() => { if (!controller.signal.aborted) setChecked({ code, result: null }); });
    return () => controller.abort();
  }, [code]);

  async function search() {
    const text = description.trim();
    if (text.length < 2) return;
    setBusy(true);
    try {
      const found = await ncm.search(text);
      if (found.status === "unavailable") { setUnavailable(true); setResults(null); }
      else setResults(found.items);
    } catch { setResults([]); }
    finally { setBusy(false); }
  }

  return (
    <div className="-mt-1 flex flex-col gap-2 text-[12.5px] text-text-3 sm:col-span-6" data-testid="ncm-search">
      {check?.status === "expired" && <p role="alert" className="text-warn">{t("expired", { date: check.entry.validTo ? brDay(check.entry.validTo) : "" })}</p>}
      {check?.status === "not_found" && <p role="alert" className="text-warn">{t("notFound")}</p>}
      {check?.status === "valid" && <p className="text-text-2">{maskNcm(check.entry.code)}: {check.entry.description}</p>}
      <p className="flex flex-wrap gap-3">
        {!unavailable && <button type="button" className="underline disabled:opacity-50" disabled={busy || description.trim().length < 2} onClick={() => void search()}>{t("byDescription")}</button>}
        <a href={NCM_LOOKUP} target="_blank" rel="noreferrer" className="underline">{ti("ncmLookup")}</a>
      </p>
      {results !== null && (results.length === 0
        ? <p>{t("none")}</p>
        : (
          <ul className="flex flex-col gap-1" aria-label={t("results")}>
            {results.map((entry) => (
              <li key={entry.code}>
                <button type="button" className="text-left hover:underline" onClick={() => { onPick(entry.code); setResults(null); }}>
                  <span className="font-mono text-text">{maskNcm(entry.code)}</span> {entry.heading ? `${entry.heading} – ` : ""}{entry.description}
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}
