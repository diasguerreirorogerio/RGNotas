"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Printer, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DetailSkeleton } from "@/components/ui/detail-skeleton";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi } from "@/lib/api";
import { closingReceiptHtml, meansOrder, printHtml, todayInSaoPaulo } from "@/lib/cash-closing";
import { getNfceCashClosing, type NfceCashClosing } from "@/lib/nfe";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** The same company the quick sale remembers. */
const COMPANY_KEY = "rgnotas.pos.company";

/** The cash closing of the quick sale: what the register sold on a day, by payment means, ready to print. */
export default function CashClosingPage() {
  const t = useTranslations("CashClosing");
  const tm = useTranslations("Nfe.form.paymentMeans");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [date, setDate] = useState(() => todayInSaoPaulo());
  const [closing, setClosing] = useState<NfceCashClosing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const today = todayInSaoPaulo();
  const money = (value: string) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { style: "currency", currency: "BRL" }).format(Number(value));
  const means = (tPag: string) => (tm.has(tPag) ? tm(tPag) : t("otherMeans", { code: tPag }));
  const dateText = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString(locale === "pt" ? "pt-BR" : "en-US");

  useEffect(() => {
    collectAll((cursor) => companiesApi.list({ limit: 100, cursor }))
      .then((list) => {
        setCompanies(list);
        let saved = "";
        try { saved = localStorage.getItem(COMPANY_KEY) ?? ""; } catch { /* blocked storage */ }
        setCompanyId(list.some((c) => c.id === saved) ? saved : (list[0]?.id ?? ""));
      })
      .catch((cause: unknown) => { setCompanies([]); setError(apiError(cause, t("loadFailed"))); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!companyId || !date) return;
    const controller = new AbortController();
    getNfceCashClosing(companyId, date, controller.signal)
      .then((value) => { setClosing(value); setError(null); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setClosing(null); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, date, revision]);

  const company = companies?.find((c) => c.id === companyId);
  const shown = closing && closing.companyId === companyId && closing.date === date ? closing : null;

  function print() {
    if (!shown) return;
    const rows: Array<[string, string] | "rule"> = [
      [t("sold", { count: shown.sold.count }), money(shown.sold.total)],
      ...(shown.firstNumber !== null ? [[t("numbers"), `${shown.firstNumber} – ${shown.lastNumber}`] as [string, string]] : []),
      "rule",
      ...meansOrder(shown).map((m) => [`${means(m.tPag)} (${m.count})`, money(m.amount)] as [string, string]),
      ...(Number(shown.change) > 0 ? [[t("change"), `- ${money(shown.change)}`] as [string, string]] : []),
      [t("cashInDrawer"), money(shown.cashInDrawer)],
      "rule",
      [t("cancelled", { count: shown.cancelled.count }), money(shown.cancelled.total)],
      ...(shown.offline.count > 0 ? [[t("offline", { count: shown.offline.count }), money(shown.offline.total)] as [string, string]] : []),
      ...(shown.pending.count > 0 ? [[t("pending", { count: shown.pending.count }), money(shown.pending.total)] as [string, string]] : []),
    ];
    printHtml(closingReceiptHtml({
      title: t("receiptTitle"),
      company: company?.tradeName || company?.legalName || "",
      date: dateText(shown.date),
      generatedAt: t("generatedAt", { when: new Date(shown.generatedAt).toLocaleString(locale === "pt" ? "pt-BR" : "en-US") }),
      rows,
    }));
  }

  if (companies === null) return <div className="flex flex-col gap-6"><PageHeader title={t("title")} subtitle={t("subtitle")} /><DetailSkeleton label={tc("loading")} /></div>;

  return (
    <div className="flex max-w-[760px] flex-col gap-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={(
          <>
            <Link href="/app/pos" className="btn btn-secondary">{t("backToSale")}</Link>
            <Button variant="secondary" onClick={() => setRevision((v) => v + 1)}><RefreshCw size={16} aria-hidden /> {t("refresh")}</Button>
            <Button onClick={print} disabled={!shown}><Printer size={16} aria-hidden /> {t("print")}</Button>
          </>
        )}
      />

      <div className="flex flex-wrap gap-4">
        {companies.length > 1 && (
          <Field label={t("company")}>
            {(c) => (
              <Select {...c} className="min-w-[260px]" value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
                {companies.map((c2) => <option key={c2.id} value={c2.id}>{c2.tradeName || c2.legalName}</option>)}
              </Select>
            )}
          </Field>
        )}
        <Field label={t("date")}>
          {(c) => <Input {...c} type="date" max={today} value={date} onChange={(event) => setDate(event.target.value || today)} />}
        </Field>
      </div>

      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {!error && !shown && companyId && <DetailSkeleton label={tc("loading")} />}
      {companies.length === 0 && <p className="text-[14px] text-text-2">{t("noCompany")}</p>}

      {shown && (
        <div className="flex flex-col gap-4" data-testid="cash-closing">
          {date === today && <p role="note" className="banner">{t("dayOpen")}</p>}
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="flex flex-col gap-1 p-5"><span className="text-[13px] text-text-3">{t("sold", { count: shown.sold.count })}</span><span className="text-[24px] font-semibold tabular-nums text-text" data-testid="cash-sold">{money(shown.sold.total)}</span></Card>
            <Card className="flex flex-col gap-1 p-5"><span className="text-[13px] text-text-3">{t("cashInDrawer")}</span><span className="text-[24px] font-semibold tabular-nums text-text" data-testid="cash-drawer">{money(shown.cashInDrawer)}</span></Card>
            <Card className="flex flex-col gap-1 p-5"><span className="text-[13px] text-text-3">{t("cancelled", { count: shown.cancelled.count })}</span><span className="text-[24px] font-semibold tabular-nums text-text">{money(shown.cancelled.total)}</span></Card>
          </div>
          <Card className="flex flex-col gap-2 p-5">
            <h2 className="font-medium">{t("byMeans")}</h2>
            {shown.byMeans.length === 0 ? <p className="text-[14px] text-text-3">{t("noSales")}</p> : (
              <table className="w-full text-[14px]">
                <caption className="sr-only">{t("byMeans")}</caption>
                <thead><tr className="text-left text-[12.5px] text-text-3"><th className="py-1 font-normal">{t("means")}</th><th className="py-1 text-right font-normal">{t("notes")}</th><th className="py-1 text-right font-normal">{t("amount")}</th></tr></thead>
                <tbody>
                  {meansOrder(shown).map((m) => (
                    <tr key={m.tPag} className="border-t border-border"><td className="py-1.5">{means(m.tPag)}</td><td className="py-1.5 text-right tabular-nums">{m.count}</td><td className="py-1.5 text-right tabular-nums">{money(m.amount)}</td></tr>
                  ))}
                  {Number(shown.change) > 0 && <tr className="border-t border-border text-text-2"><td className="py-1.5">{t("change")}</td><td /><td className="py-1.5 text-right tabular-nums">- {money(shown.change)}</td></tr>}
                </tbody>
              </table>
            )}
            {shown.firstNumber !== null && <p className="text-[13px] text-text-3">{t("numbersRange", { first: shown.firstNumber, last: shown.lastNumber ?? shown.firstNumber })}</p>}
          </Card>
          {(shown.offline.count > 0 || shown.pending.count > 0 || shown.notIssued > 0) && (
            <ul className="banner banner-warn flex flex-col gap-1 text-[13px]">
              {shown.offline.count > 0 && <li>{t("offlineNote", { count: shown.offline.count, total: money(shown.offline.total) })}</li>}
              {shown.pending.count > 0 && <li>{t("pendingNote", { count: shown.pending.count, total: money(shown.pending.total) })}</li>}
              {shown.notIssued > 0 && <li>{t("notIssuedNote", { count: shown.notIssued })}</li>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
