"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTableSkeleton } from "@/components/ui/data-table";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { maskCurrency } from "@/lib/masks";
import { activityTotal, centsToField, MEI_ACTIVITIES, reaisOf, withNoteTotal, withoutNoteTotal, type MeiActivity, type MeiReport, type MeiReportMonth } from "@/lib/mei-report";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const currentYear = () => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric" }).format(new Date()));
const currentMonth = () => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", month: "numeric" }).format(new Date()));

/**
 * Relatório Mensal das Receitas Brutas of a MEI: what was sold each month, with and without a note,
 * in commerce, industry and services. The notes come from RGNotas; what was sold without a note is
 * typed here. The month prints in the layout of the official form, to sign and keep with the notes.
 */
export default function MeiReportPage() {
  const t = useTranslations("Reports.mei");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { fiscalEnvironment, can } = useAuth();
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const money = (cents: number) => new Intl.NumberFormat(tag, { style: "currency", currency: "BRL" }).format(cents / 100);
  const monthName = (month: number) => new Intl.DateTimeFormat(tag, { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, month - 1, 1)));

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(currentMonth);
  const [report, setReport] = useState<MeiReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What the person typed, for the month it was typed for; another month starts from the saved values. */
  const [typed, setTyped] = useState<{ key: string; values: Record<MeiActivity, string> } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const canEdit = can("nfse.companies.manage");

  useEffect(() => {
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment]);

  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    companiesApi.meiReport(companyId, year, controller.signal)
      .then((result) => { if (!controller.signal.aborted) { setReport(result); setError(null); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setReport(null); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, year]);

  const selected: MeiReportMonth | undefined = report?.months.find((m) => m.month === month);
  const draftKey = `${report?.company.id ?? ""}-${report?.year ?? ""}-${month}`;
  const draft: Record<MeiActivity, string> = typed && typed.key === draftKey ? typed.values
    : selected ? { commerce: centsToField(selected.withoutNote.commerce), industry: centsToField(selected.withoutNote.industry), services: centsToField(selected.withoutNote.services) }
    : { commerce: "", industry: "", services: "" };
  const saved = savedKey === draftKey;
  const setDraft = (values: Record<MeiActivity, string>) => { setSavedKey(null); setTyped({ key: draftKey, values }); };

  async function save() {
    if (!companyId) return;
    const reais = { commerce: reaisOf(draft.commerce), industry: reaisOf(draft.industry), services: reaisOf(draft.services) };
    if (Object.values(reais).some((value) => Number.isNaN(value))) { setError(t("invalidAmount")); return; }
    setSaving(true); setError(null);
    try { setReport(await companiesApi.setMeiWithoutNote(companyId, year, month, reais)); setTyped(null); setSavedKey(draftKey); }
    catch (cause: unknown) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  const years = Array.from({ length: 5 }, (_, index) => currentYear() - index);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/app/reports" className="btn btn-ghost w-fit print:hidden"><ArrowLeft size={15} aria-hidden /> {t("back")}</Link>
      <div className="print:hidden">
        <PageHeader title={t("title")} subtitle={t("subtitle")} actions={selected ? <Button onClick={() => window.print()}><Printer size={16} aria-hidden /> {t("print")}</Button> : undefined} />
      </div>

      <div className="flex flex-wrap gap-4 print:hidden">
        {companies && companies.length > 1 && (
          <Field label={t("company")}>
            {(c) => <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => setCompanyId(event.target.value)}>{companies.map((item) => <option key={item.id} value={item.id}>{item.tradeName || item.legalName}</option>)}</Select>}
          </Field>
        )}
        <Field label={t("year")}>{(c) => <Select {...c} value={String(year)} onChange={(event) => setYear(Number(event.target.value))}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</Select>}</Field>
        <Field label={t("month")}>{(c) => <Select {...c} value={String(month)} onChange={(event) => setMonth(Number(event.target.value))}>{Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</Select>}</Field>
      </div>

      {error && <p role="alert" className="banner banner-danger print:hidden">{error}</p>}
      {report && !report.live && <p role="note" className="banner banner-info print:hidden">{t("testCompany")}</p>}
      {report && report.live && !report.isMei && <p role="note" className="banner banner-warn print:hidden">{t("notMei")}</p>}

      {companies === null || (companyId && !report && !error) ? <DataTableSkeleton label={tc("loading")} /> : report && selected ? (
        <>
          <section className="print-sheet flex flex-col gap-4 rounded-lg bg-surface p-4" data-testid="mei-report-sheet">
            <header className="flex flex-col gap-1">
              <h2 className="text-[16px] font-semibold text-text">{t("sheetTitle")}</h2>
              <p className="text-[13px] text-text-2">{t("sheetCompany", { name: report.company.legalName, taxId: report.company.taxId })}</p>
              <p className="text-[13px] text-text-2">{t("sheetPeriod", { month: monthName(month), year: report.year })}</p>
            </header>
            <table className="w-full text-[13.5px]">
              <tbody>
                {MEI_ACTIVITIES.map((activity, index) => (
                  <ActivityRows key={activity} roman={["I", "II", "III"][index]} label={t(`activity.${activity}`)} withNote={money(selected.withNote[activity])} withoutNote={money(selected.withoutNote[activity])} total={money(activityTotal(selected, activity))} t={t} />
                ))}
                <tr className="border-t-2 border-border font-semibold">
                  <td className="py-2">{t("grandTotal")}</td>
                  <td className="py-2 text-right tabular-nums" data-testid="mei-month-total">{money(selected.total)}</td>
                </tr>
              </tbody>
            </table>
            <p className="text-[12.5px] text-text-3">{t("sheetNote")}</p>
            <div className="mt-6 hidden grid-cols-2 gap-8 text-[13px] print:grid">
              <p className="border-t border-border pt-1">{t("placeDate")}</p>
              <p className="border-t border-border pt-1">{t("signature")}</p>
            </div>
          </section>

          <Card className="flex flex-col gap-4 p-5 print:hidden">
            <h2 className="font-medium">{t("withoutNoteTitle", { month: monthName(month) })}</h2>
            <p className="text-[12.5px] text-text-3">{t("withoutNoteHint")}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {MEI_ACTIVITIES.map((activity) => (
                <Field key={activity} label={t(`activity.${activity}`)}>{(c) => <Input {...c} inputMode="decimal" placeholder="0,00" disabled={!canEdit} value={draft[activity]} onChange={(event) => setDraft({ ...draft, [activity]: maskCurrency(event.target.value) })} />}</Field>
              ))}
            </div>
            <div className="flex items-center gap-3">
              {canEdit && <Button onClick={() => void save()} loading={saving}>{t("save")}</Button>}
              {saved && <p role="status" className="text-[13px] text-text-2">{t("saved")}</p>}
            </div>
          </Card>

          <Card className="flex flex-col gap-3 p-5 print:hidden">
            <h2 className="font-medium">{t("yearTitle", { year: report.year })}</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-[13px]">
                <thead><tr className="text-left text-text-3"><th className="py-1 font-medium">{t("month")}</th><th className="py-1 text-right font-medium">{t("withNote")}</th><th className="py-1 text-right font-medium">{t("withoutNote")}</th><th className="py-1 text-right font-medium">{t("total")}</th></tr></thead>
                <tbody>
                  {report.months.map((m) => (
                    <tr key={m.month} className={`border-t border-border ${m.month === month ? "font-medium text-text" : "text-text-2"}`}>
                      <td className="py-1"><button type="button" className="underline-offset-2 hover:underline" onClick={() => setMonth(m.month)}>{monthName(m.month)}</button></td>
                      <td className="py-1 text-right tabular-nums">{money(withNoteTotal(m))}</td>
                      <td className="py-1 text-right tabular-nums">{money(withoutNoteTotal(m))}</td>
                      <td className="py-1 text-right tabular-nums">{money(m.total)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-border font-semibold text-text"><td className="py-1">{t("yearTotal")}</td><td className="py-1 text-right tabular-nums">{money(withNoteTotal(report.totals))}</td><td className="py-1 text-right tabular-nums">{money(withoutNoteTotal(report.totals))}</td><td className="py-1 text-right tabular-nums" data-testid="mei-year-total">{money(report.totals.total)}</td></tr>
                </tbody>
              </table>
            </div>
            <p className="text-[12.5px] text-text-3">{t("dasnHint", { commerce: money(activityTotal(report.totals, "commerce") + activityTotal(report.totals, "industry")), services: money(activityTotal(report.totals, "services")) })}</p>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function ActivityRows({ roman, label, withNote, withoutNote, total, t }: { roman: string; label: string; withNote: string; withoutNote: string; total: string; t: (key: string) => string }) {
  return (
    <>
      <tr className="border-t border-border"><td className="pt-3 font-medium text-text" colSpan={2}>{roman} – {label}</td></tr>
      <tr><td className="py-0.5 pl-4 text-text-2">{t("withNoteLine")}</td><td className="py-0.5 text-right tabular-nums">{withNote}</td></tr>
      <tr><td className="py-0.5 pl-4 text-text-2">{t("withoutNoteLine")}</td><td className="py-0.5 text-right tabular-nums">{withoutNote}</td></tr>
      <tr><td className="py-0.5 pl-4 font-medium text-text">{t("activityTotal")}</td><td className="py-0.5 text-right font-medium tabular-nums">{total}</td></tr>
    </>
  );
}
