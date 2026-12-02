"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api";
import { errorCodeKey } from "@/lib/api-errors";
import { listNfeSequences, setNfeNextNumber, type NfeSequence } from "@/lib/nfe";
import { useApiErrorText } from "@/lib/use-api-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface NfeSequencesCardProps { companyId: string; canManage: boolean }

const key = (s: { model: number; series: number }) => `${s.model}:${s.series}`;

/** The next NF-e / NFC-e number of each series. It only moves forward: the API refuses a number already used. */
export function NfeSequencesCard({ companyId, canManage }: NfeSequencesCardProps) {
  const t = useTranslations("Nfe.sequences");
  const errorText = useApiErrorText();
  const [rows, setRows] = useState<NfeSequence[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ row: string; tone: "ok" | "error"; text: string } | null>(null);
  const [extra, setExtra] = useState<{ model: "55" | "65"; series: string; next: string }>({ model: "55", series: "", next: "" });

  useEffect(() => {
    const controller = new AbortController();
    listNfeSequences(companyId, controller.signal)
      .then((value) => setRows(value))
      .catch((cause: unknown) => { if (!controller.signal.aborted) setLoadError(errorText(cause, t("loadFailed"))); });
    return () => controller.abort();
  }, [companyId]); // eslint-disable-line react-hooks/exhaustive-deps -- load once per company

  async function save(model: 55 | 65, series: number, raw: string, rowKey: string) {
    const nextNumber = Number(raw);
    if (!Number.isInteger(nextNumber) || nextNumber < 1 || nextNumber > 999_999_999) {
      setMessage({ row: rowKey, tone: "error", text: t("invalidNumber") });
      return;
    }
    setBusy(rowKey); setMessage(null);
    try {
      const updated = await setNfeNextNumber(companyId, model, series, nextNumber);
      setRows((current) => {
        const others = (current ?? []).filter((r) => key(r) !== key(updated));
        return [...others, updated].sort((a, b) => a.model - b.model || a.series - b.series);
      });
      setDrafts((d) => { const next = { ...d }; delete next[rowKey]; return next; });
      setMessage({ row: rowKey, tone: "ok", text: t("saved", { next: updated.nextNumber }) });
      if (rowKey === "extra") setExtra({ model: extra.model, series: "", next: "" });
    } catch (cause: unknown) {
      const minimum = cause instanceof ApiError ? cause.details?.find((d) => typeof d.minimum === "number")?.minimum : undefined;
      const below = cause instanceof ApiError && cause.code !== undefined && errorCodeKey(cause.code) === "nfe_number_below_current";
      setMessage({ row: rowKey, tone: "error", text: below && minimum !== undefined ? t("belowCurrent", { minimum }) : errorText(cause, t("saveFailed")) });
    } finally { setBusy(null); }
  }

  if (loadError) return <p role="alert" className="banner banner-danger">{loadError}</p>;
  if (!rows) return <p className="text-sm text-text-3" role="status">{t("loading")}</p>;

  const feedback = (rowKey: string) => message?.row === rowKey
    ? <p role={message.tone === "error" ? "alert" : "status"} className={`banner ${message.tone === "error" ? "banner-danger" : "banner-ok"} sm:col-span-4`}>{message.text}</p>
    : null;

  return (
    <Card id="nfe-numbering" className="flex scroll-mt-24 flex-col gap-4 p-5" aria-labelledby="nfe-numbering-title">
      <div>
        <h2 id="nfe-numbering-title" className="text-base font-medium">{t("title")}</h2>
        <p className="mt-0.5 text-[13px] text-text-3">{t("subtitle")}</p>
      </div>
      <ul className="flex flex-col gap-3" data-testid="nfe-sequences">
        {rows.map((row) => {
          const rowKey = key(row);
          const draft = drafts[rowKey] ?? String(row.nextNumber);
          return (
            <li key={rowKey} className="grid items-end gap-2 sm:grid-cols-4">
              <div className="flex flex-col">
                <span className="text-sm font-medium">{t(row.type)} · {t("series", { series: row.series })}{row.isDefault ? ` · ${t("default")}` : ""}</span>
                <span className="text-[13px] text-text-3">{row.lastNumber > 0 ? t("lastUsed", { last: row.lastNumber }) : t("noneUsed")}</span>
              </div>
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="field-label">{t("nextNumber")}</span>
                <input className="field" inputMode="numeric" value={draft} disabled={!canManage || busy !== null} aria-label={`${t("nextNumber")} – ${t(row.type)} ${t("series", { series: row.series })}`}
                  onChange={(event) => setDrafts((d) => ({ ...d, [rowKey]: event.target.value.replace(/\D/g, "") }))} />
              </label>
              {canManage && <div><Button type="button" loading={busy === rowKey} disabled={busy !== null || draft === String(row.nextNumber) || draft === ""} onClick={() => void save(row.model, row.series, draft, rowKey)}>{t("save")}</Button></div>}
              {feedback(rowKey)}
            </li>
          );
        })}
      </ul>
      {canManage && (
        <form noValidate className="grid items-end gap-2 border-t border-border-soft pt-4 sm:grid-cols-4" onSubmit={(event) => { event.preventDefault(); const series = Number(extra.series); if (!Number.isInteger(series) || series < 0 || series > 999 || extra.series === "") { setMessage({ row: "extra", tone: "error", text: t("invalidSeries") }); return; } void save(Number(extra.model) as 55 | 65, series, extra.next, "extra"); }}>
          <p className="text-[13px] text-text-3 sm:col-span-4">{t("otherSeries")}</p>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">{t("type")}</span>
            <select className="field" value={extra.model} onChange={(event) => setExtra({ ...extra, model: event.target.value === "65" ? "65" : "55" })}>
              <option value="55">{t("nfe")}</option>
              <option value="65">{t("nfce")}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">{t("seriesLabel")}</span>
            <input className="field" inputMode="numeric" value={extra.series} onChange={(event) => setExtra({ ...extra, series: event.target.value.replace(/\D/g, "").slice(0, 3) })} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">{t("nextNumber")}</span>
            <input className="field" inputMode="numeric" value={extra.next} onChange={(event) => setExtra({ ...extra, next: event.target.value.replace(/\D/g, "") })} />
          </label>
          <div><Button type="submit" loading={busy === "extra"} disabled={busy !== null || extra.next === ""}>{t("save")}</Button></div>
          {feedback("extra")}
        </form>
      )}
      <p className="text-[13px] text-text-3">{t("forwardOnly")}</p>
    </Card>
  );
}
