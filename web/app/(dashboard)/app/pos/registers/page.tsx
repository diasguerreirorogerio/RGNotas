"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DetailSkeleton } from "@/components/ui/detail-skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi } from "@/lib/api";
import { cashSessions, type CashSession, type CashSessionDetail } from "@/lib/cash-sessions";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** The same company the quick sale remembers. */
const COMPANY_KEY = "rgnotas.pos.company";

/** The registers of a company: who opened them, the float, and what was counted at the closing. */
export default function CashRegistersPage() {
  const t = useTranslations("CashRegisters");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const money = (value: string | number) => new Intl.NumberFormat(tag, { style: "currency", currency: "BRL" }).format(Number(value));
  const when = (iso: string) => new Intl.DateTimeFormat(tag, { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [loaded, setLoaded] = useState<{ companyId: string; list: CashSession[] } | null>(null);
  const [detail, setDetail] = useState<CashSessionDetail | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    if (!companyId) return;
    const controller = new AbortController();
    cashSessions
      .list(companyId, controller.signal)
      .then((list) => { setLoaded({ companyId, list }); setError(null); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(apiError(cause, t("loadFailed"))); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  async function show(id: string) {
    setOpening(id);
    try { setDetail(await cashSessions.detail(companyId, id)); }
    catch (cause) { setError(apiError(cause, t("loadFailed"))); }
    finally { setOpening(null); }
  }

  const list = loaded?.companyId === companyId ? loaded.list : null;
  const shownDetail = detail?.companyId === companyId ? detail : null;
  const differenceText = (value: number) => (value === 0 ? t("matches") : t(value < 0 ? "short" : "over", { amount: money(Math.abs(value)) }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={<Link href="/app/pos" className="btn btn-secondary">{t("back")}</Link>} />
      {error && <p role="alert" className="banner banner-danger">{error}</p>}

      {companies !== null && companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setCompanyId(event.target.value); setDetail(null); }}>
              {companies.map((item) => <option key={item.id} value={item.id}>{item.tradeName || item.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      {companies === null || (companyId && list === null && !error) ? (
        <DetailSkeleton label={tc("loading")} />
      ) : list === null || list.length === 0 ? (
        <EmptyState icon={Wallet} title={t("empty.title")} description={t("empty.body")} action={<Link href="/app/pos" className="btn">{t("empty.action")}</Link>} />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="text-left text-text-3">
                <th className="px-4 py-2.5 font-medium">{t("columns.operator")}</th>
                <th className="px-4 py-2.5 font-medium">{t("columns.opened")}</th>
                <th className="px-4 py-2.5 font-medium">{t("columns.closed")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("columns.expected")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("columns.counted")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("columns.difference")}</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {list.map((s) => {
                const diff = s.countedCash !== null && s.expectedCash !== null ? Math.round((Number(s.countedCash) - Number(s.expectedCash)) * 100) / 100 : null;
                return (
                  <tr key={s.id} className="border-t border-border">
                    <td className="px-4 py-2.5">{s.operatorName}</td>
                    <td className="px-4 py-2.5">{when(s.openedAt)}</td>
                    <td className="px-4 py-2.5">{s.closedAt ? when(s.closedAt) : <span className="badge">{t("stillOpen")}</span>}</td>
                    <td className="px-4 py-2.5 text-right">{s.expectedCash !== null ? money(s.expectedCash) : "—"}</td>
                    <td className="px-4 py-2.5 text-right">{s.countedCash !== null ? money(s.countedCash) : "—"}</td>
                    <td className={`px-4 py-2.5 text-right ${diff !== null && diff !== 0 ? "font-medium text-danger" : ""}`}>{diff !== null ? (diff === 0 ? money(0) : `${diff < 0 ? "−" : "+"} ${money(Math.abs(diff))}`) : "—"}</td>
                    <td className="px-4 py-2.5 text-right"><Button variant="ghost" size="sm" loading={opening === s.id} onClick={() => void show(s.id)}>{t("details")}</Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {shownDetail && (
        <Card className="flex flex-col gap-4 p-5" data-testid="register-detail">
          <h2 className="font-medium text-text">{t("detailTitle", { name: shownDetail.operatorName, when: when(shownDetail.openedAt) })}</h2>
          <dl className="grid max-w-[420px] grid-cols-2 gap-x-4 gap-y-1 text-[13.5px]">
            <dt className="text-text-2">{t("float")}</dt><dd className="text-right">{money(shownDetail.totals.openingFloat)}</dd>
            <dt className="text-text-2">{t("salesCash")}</dt><dd className="text-right">{money(shownDetail.totals.salesCash)}</dd>
            <dt className="text-text-2">{t("supplies")}</dt><dd className="text-right">{money(shownDetail.totals.supplies)}</dd>
            <dt className="text-text-2">{t("withdrawals")}</dt><dd className="text-right">− {money(shownDetail.totals.withdrawals)}</dd>
            <dt className="font-medium text-text">{t("columns.expected")}</dt><dd className="text-right font-medium">{money(shownDetail.totals.expectedCash)}</dd>
            {shownDetail.countedCash !== null && <><dt className="text-text-2">{t("columns.counted")}</dt><dd className="text-right">{money(shownDetail.countedCash)}</dd></>}
            <dt className="text-text-2">{t("sold", { count: shownDetail.sales.sold.count })}</dt><dd className="text-right">{money(shownDetail.sales.sold.total)}</dd>
          </dl>
          {shownDetail.difference !== null && <p role="status" className={Number(shownDetail.difference) === 0 ? "text-text-2" : "font-medium text-danger"}>{differenceText(Number(shownDetail.difference))}</p>}
          {shownDetail.closedByName && <p className="text-[13px] text-text-2">{t("closedBy", { name: shownDetail.closedByName })}{shownDetail.note ? ` · ${shownDetail.note}` : ""}</p>}
          {shownDetail.movements.length > 0 && (
            <ul className="flex flex-col gap-1 text-[13.5px]">
              {shownDetail.movements.map((m) => (
                <li key={m.id} className="flex justify-between gap-4 border-t border-border pt-1">
                  <span>{t(m.kind)} · {when(m.createdAt)} · {m.userName}{m.note ? ` · ${m.note}` : ""}</span>
                  <span>{m.kind === "withdrawal" ? "−" : "+"} {money(m.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
