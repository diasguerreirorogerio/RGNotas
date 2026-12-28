"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Gift } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { collectAll, companies as companiesApi, loyalty as api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { currentMonth, parseAdjustCents, parseCashbackPercent, type LoyaltyCustomer, type LoyaltyEntry, type LoyaltyProgram, type LoyaltySummary } from "@/lib/loyalty";
import { maskTaxId } from "@/lib/masks";
import { formatBrl } from "@/lib/platform-admin";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** Cashback: the rule of the company and the balance of each customer, earned and used at the quick sale. */
export default function LoyaltyPage() {
  const t = useTranslations("Loyalty");
  const locale = useLocale();
  const toast = useToast();
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const allowed = can("nfe.documents.view");
  const canEdit = can("nfe.documents.issue");

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [program, setProgram] = useState<LoyaltyProgram | null>(null);
  const [active, setActive] = useState(false);
  const [percent, setPercent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [taxId, setTaxId] = useState("");
  const [customer, setCustomer] = useState<LoyaltyCustomer | null>(null);
  const [looking, setLooking] = useState(false);
  const [month, setMonth] = useState(currentMonth);
  const [summary, setSummary] = useState<LoyaltySummary | null>(null);
  const [summaryVersion, setSummaryVersion] = useState(0);
  const [adjustSign, setAdjustSign] = useState<1 | -1>(1);
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjusting, setAdjusting] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment, allowed]);

  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    api.program(companyId, controller.signal)
      .then((value) => { if (!controller.signal.aborted) { setProgram(value); setActive(value.active); setPercent(value.cashbackPercent.replace(".", ",")); setError(null); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(apiError(cause, t("loadFailed"))); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  // What the company owes its customers today and what moved in the chosen month.
  useEffect(() => {
    if (!companyId || !/^\d{4}-\d{2}$/.test(month)) return;
    const controller = new AbortController();
    api.summary(companyId, month, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setSummary(value); })
      .catch(() => { if (!controller.signal.aborted) setSummary(null); });
    return () => controller.abort();
  }, [companyId, month, summaryVersion]);

  async function adjust(event: FormEvent) {
    event.preventDefault();
    if (!customer) return;
    const cents = parseAdjustCents(adjustAmount);
    const description = adjustReason.trim();
    if (cents === null || description.length < 3) { toast.error(t("adjust.invalid")); return; }
    setAdjusting(true);
    try {
      const result = await api.adjust(companyId, customer.taxId, { amountCents: adjustSign * cents, description });
      toast.success(t("adjust.saved", { amount: formatBrl(result.balanceCents, locale) }));
      setAdjustAmount(""); setAdjustReason("");
      setCustomer(await api.customer(companyId, customer.taxId));
      setSummaryVersion((v) => v + 1);
    } catch (cause) { toast.error(apiError(cause, t("adjust.failed"))); }
    finally { setAdjusting(false); }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const rate = parseCashbackPercent(percent);
    if (rate === null || (active && rate === 0)) { toast.error(t("program.invalid")); return; }
    setSaving(true);
    try {
      const saved = await api.save(companyId, { active, cashbackPercent: rate });
      setProgram(saved);
      toast.success(t("program.saved"));
    } catch (cause) { toast.error(apiError(cause, t("program.failed"))); }
    finally { setSaving(false); }
  }

  async function lookUp(event: FormEvent) {
    event.preventDefault();
    setLooking(true);
    try { setCustomer(await api.customer(companyId, taxId.replace(/[^0-9A-Za-z]/g, ""))); }
    catch (cause) { setCustomer(null); toast.error(apiError(cause, t("customer.failed"))); }
    finally { setLooking(false); }
  }

  if (!allowed) return <EmptyState title={t("title")} description={t("noPermission")} />;

  const money = (value: number) => formatBrl(value, locale);
  const columns: Column<LoyaltyEntry>[] = [
    { id: "date", header: t("columns.date"), primary: true, cell: (e) => <span className="tabular-nums">{new Date(e.createdAt).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</span> },
    { id: "kind", header: t("columns.kind"), cell: (e) => <span>{t(`kind.${e.kind}`)}{!e.counts && <Badge className="ml-2">{t("voided")}</Badge>}</span> },
    { id: "note", header: t("columns.note"), cell: (e) => <span className="text-text-2">{e.note?.number ? `NFC-e ${e.note.number}` : e.description ?? "—"}</span> },
    { id: "amount", header: t("columns.amount"), align: "right", cell: (e) => <span className={`tabular-nums ${e.counts ? "" : "text-text-4 line-through"}`}>{money(e.amountCents)}</span> },
  ];
  const loading = companies === null || (companyId !== "" && program === null && error === null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      {companies && companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setProgram(null); setCustomer(null); setSummary(null); setCompanyId(event.target.value); }}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      {error && <p role="alert" className="banner banner-danger">{error}</p>}

      {loading ? <DataTableSkeleton label={t("loading")} /> : companies && companies.length === 0 ? (
        <EmptyState icon={Gift} title={t("noCompany")} />
      ) : (
        <>
          <Card className="p-4">
            <form className="flex flex-wrap items-end gap-4 text-[13px]" onSubmit={(event) => void save(event)} aria-label={t("program.title")}>
              <label className="flex items-center gap-2"><input type="checkbox" checked={active} disabled={!canEdit} onChange={(e) => setActive(e.target.checked)} />{t("program.active")}</label>
              <label className="flex w-[160px] flex-col gap-1"><span className="text-text-3">{t("program.percent")}</span><Input inputMode="decimal" value={percent} placeholder="2" disabled={!canEdit} onChange={(e) => setPercent(e.target.value)} /></label>
              {canEdit && <Button type="submit" loading={saving}>{t("program.save")}</Button>}
              <p className="w-full text-[12.5px] text-text-3">{t("program.hint")}</p>
            </form>
          </Card>

          <section className="flex flex-col gap-3" aria-label={t("summary.title")}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-[17px] font-semibold text-text">{t("summary.title")}</h2>
              <label className="flex flex-col gap-1 text-[13px]"><span className="text-text-3">{t("summary.month")}</span><Input type="month" className="w-[170px]" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
            </div>
            {summary && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="loyalty-summary">
                <Card className="p-4"><p className="text-[12.5px] text-text-3">{t("summary.open")}</p><p className="text-[20px] font-semibold tabular-nums text-text">{money(summary.openBalanceCents)}</p><p className="text-[12px] text-text-3">{t("summary.openHint", { count: summary.customersWithBalance })}</p></Card>
                <Card className="p-4"><p className="text-[12.5px] text-text-3">{t("summary.earned")}</p><p className="text-[20px] font-semibold tabular-nums text-text">{money(summary.earnedCents)}</p></Card>
                <Card className="p-4"><p className="text-[12.5px] text-text-3">{t("summary.redeemed")}</p><p className="text-[20px] font-semibold tabular-nums text-text">{money(summary.redeemedCents)}</p></Card>
                <Card className="p-4"><p className="text-[12.5px] text-text-3">{t("summary.adjusted")}</p><p className="text-[20px] font-semibold tabular-nums text-text">{money(summary.adjustedCents)}</p></Card>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-3" aria-label={t("customer.title")}>
            <h2 className="text-[17px] font-semibold text-text">{t("customer.title")}</h2>
            <form className="flex flex-wrap items-end gap-3 text-[13px]" onSubmit={(event) => void lookUp(event)}>
              <label className="flex w-[240px] flex-col gap-1"><span className="text-text-3">{t("customer.taxId")}</span><Input inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={taxId} onChange={(e) => setTaxId(maskTaxId(e.target.value))} /></label>
              <Button type="submit" variant="secondary" loading={looking} disabled={!taxId.trim()}>{t("customer.look")}</Button>
            </form>
            {customer && (
              <>
                <p className="text-[15px] text-text" data-testid="loyalty-balance">{t("customer.balance", { amount: money(customer.balanceCents) })}</p>
                {canEdit && (
                  <form className="flex flex-wrap items-end gap-3 text-[13px]" aria-label={t("adjust.title")} onSubmit={(event) => void adjust(event)}>
                    <label className="flex flex-col gap-1"><span className="text-text-3">{t("adjust.type")}</span>
                      <Select value={String(adjustSign)} onChange={(e) => setAdjustSign(e.target.value === "-1" ? -1 : 1)}>
                        <option value="1">{t("adjust.credit")}</option>
                        <option value="-1">{t("adjust.debit")}</option>
                      </Select>
                    </label>
                    <label className="flex w-[130px] flex-col gap-1"><span className="text-text-3">{t("adjust.amount")}</span><Input inputMode="decimal" value={adjustAmount} placeholder="10,00" onChange={(e) => setAdjustAmount(e.target.value)} /></label>
                    <label className="flex min-w-[220px] flex-1 flex-col gap-1"><span className="text-text-3">{t("adjust.reason")}</span><Input value={adjustReason} maxLength={200} placeholder={t("adjust.reasonPlaceholder")} onChange={(e) => setAdjustReason(e.target.value)} /></label>
                    <Button type="submit" variant="secondary" loading={adjusting}>{t("adjust.save")}</Button>
                  </form>
                )}
                {customer.entries.length > 0
                  ? <DataTable columns={columns} rows={customer.entries} rowKey={(e) => e.id} caption={t("customer.title")} />
                  : <p className="text-[13px] text-text-3">{t("customer.empty")}</p>}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
