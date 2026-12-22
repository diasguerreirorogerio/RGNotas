"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { collectAll, companies as companiesApi, salespeople as api, type CommissionLine, type Salesperson } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBrl } from "@/lib/platform-admin";
import { parsePercent, thisMonth } from "@/lib/salespeople";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const cents = (amount: string) => Math.round(Number(amount) * 100);

/** Vendedores: who sells at the counter, the commission rate of each and what each earned in a month. */
export default function SalespeoplePage() {
  const t = useTranslations("Salespeople");
  const locale = useLocale();
  const toast = useToast();
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const allowed = can("nfe.documents.view");
  const canEdit = can("nfe.documents.issue");

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [month, setMonth] = useState(thisMonth());
  const [people, setPeople] = useState<Salesperson[] | null>(null);
  const [lines, setLines] = useState<CommissionLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [percent, setPercent] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment, allowed]);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!companyId) return;
    try {
      const [list, report] = await Promise.all([api.list(companyId, signal), api.commissions(companyId, month, signal)]);
      if (!signal?.aborted) { setPeople(list); setLines(report.lines); setError(null); }
    } catch (cause) { if (!signal?.aborted) { setPeople(null); setLines(null); setError(apiError(cause, t("loadFailed"))); } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, month]);

  useEffect(() => {
    const controller = new AbortController();
    // Loads on mount and on each change of company or month; the state is set after the answer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function add(event: FormEvent) {
    event.preventDefault();
    const rate = parsePercent(percent);
    if (!name.trim() || rate === null) { setFormError(t("form.invalid")); return; }
    setFormError(null);
    setBusy("create");
    try {
      await api.create(companyId, { name: name.trim(), commissionPercent: rate });
      toast.success(t("form.saved"));
      setName(""); setPercent("");
      await load();
    } catch (cause) { setFormError(apiError(cause, t("actionFailed"))); }
    finally { setBusy(null); }
  }

  async function change(person: Salesperson, patch: { commissionPercent?: number; active?: boolean }, done: string) {
    setBusy(person.id);
    try {
      await api.update(companyId, person.id, { name: person.name, commissionPercent: patch.commissionPercent ?? Number(person.commissionPercent), active: patch.active ?? person.active });
      toast.success(done);
      await load();
    } catch (cause) { toast.error(apiError(cause, t("actionFailed"))); }
    finally { setBusy(null); }
  }

  function editRate(person: Salesperson) {
    const typed = window.prompt(t("rate.prompt", { name: person.name }), person.commissionPercent.replace(".", ","));
    if (typed === null) return;
    const rate = parsePercent(typed);
    if (rate === null) { toast.error(t("form.invalid")); return; }
    void change(person, { commissionPercent: rate }, t("rate.saved"));
  }

  if (!allowed) return <EmptyState title={t("title")} description={t("noPermission")} />;

  const money = (amount: string) => formatBrl(cents(amount), locale);
  const rate = (value: string) => `${value.replace(".", locale === "pt" ? "," : ".")}%`;
  const loading = companies === null || (companyId !== "" && people === null && error === null);
  const totalCommission = (lines ?? []).reduce((sum, line) => sum + cents(line.commission), 0);

  const reportColumns: Column<CommissionLine>[] = [
    { id: "name", header: t("columns.name"), primary: true, cell: (l) => <span className="font-medium text-text">{l.name}{!l.active && <span className="ml-2 text-[12.5px] text-text-3">({t("inactive")})</span>}</span> },
    { id: "notes", header: t("columns.notes"), align: "right", cell: (l) => <span className="tabular-nums">{l.notes}</span> },
    { id: "total", header: t("columns.total"), align: "right", cell: (l) => <span className="tabular-nums">{money(l.total)}</span> },
    { id: "rate", header: t("columns.rate"), align: "right", cell: (l) => <span className="tabular-nums text-text-2">{rate(l.commissionPercent)}</span> },
    { id: "commission", header: t("columns.commission"), align: "right", cell: (l) => <span className="font-medium tabular-nums">{money(l.commission)}</span> },
  ];

  const peopleColumns: Column<Salesperson>[] = [
    { id: "name", header: t("columns.name"), primary: true, cell: (p) => <span className="font-medium text-text">{p.name}</span> },
    { id: "rate", header: t("columns.rate"), align: "right", cell: (p) => <span className="tabular-nums">{rate(p.commissionPercent)}</span> },
    { id: "status", header: t("columns.status"), cell: (p) => (p.active ? <Badge variant="accent">{t("active")}</Badge> : <Badge>{t("inactive")}</Badge>) },
    {
      id: "actions", header: t("columns.actions"), action: true, align: "right",
      cell: (p) => canEdit ? (
        <span className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => editRate(p)} aria-label={t("rate.editFor", { name: p.name })}>{t("rate.edit")}</Button>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void change(p, { active: !p.active }, p.active ? t("deactivated") : t("activated"))} aria-label={t(p.active ? "deactivateFor" : "activateFor", { name: p.name })}>{p.active ? t("deactivate") : t("activate")}</Button>
        </span>
      ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      {companies && companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setPeople(null); setLines(null); setCompanyId(event.target.value); }}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      {error && <p role="alert" className="banner banner-danger">{error}</p>}

      {loading ? <DataTableSkeleton label={t("loading")} /> : companies && companies.length === 0 ? (
        <EmptyState icon={Users} title={t("noCompany")} />
      ) : (
        <>
          <section className="flex flex-col gap-3" aria-label={t("report.title")}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-[17px] font-semibold text-text">{t("report.title")}</h2>
              <label className="flex flex-col gap-1 text-[13px]"><span className="text-text-3">{t("report.month")}</span><Input type="month" value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} /></label>
            </div>
            {lines && lines.length > 0 ? (
              <>
                <DataTable columns={reportColumns} rows={lines} rowKey={(l) => l.salespersonId} caption={t("report.title")} />
                <p className="text-right text-[13px] text-text-2">{t("report.total", { total: formatBrl(totalCommission, locale) })}</p>
              </>
            ) : <p className="text-[13px] text-text-3">{t("report.empty")}</p>}
            <p className="text-[12.5px] text-text-4">{t("report.hint")}</p>
          </section>

          <section className="flex flex-col gap-3" aria-label={t("people.title")}>
            <h2 className="text-[17px] font-semibold text-text">{t("people.title")}</h2>
            {canEdit && (
              <Card className="p-4">
                <form className="flex flex-wrap items-end gap-3 text-[13px]" onSubmit={(event) => void add(event)} aria-label={t("form.title")}>
                  <label className="flex min-w-[200px] flex-1 flex-col gap-1"><span className="text-text-3">{t("form.name")}</span><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
                  <label className="flex w-[160px] flex-col gap-1"><span className="text-text-3">{t("form.rate")}</span><Input inputMode="decimal" value={percent} placeholder="2,5" onChange={(e) => setPercent(e.target.value)} /></label>
                  <Button type="submit" loading={busy === "create"} disabled={busy !== null}>{t("form.save")}</Button>
                  {formError && <p role="alert" className="w-full text-danger">{formError}</p>}
                </form>
              </Card>
            )}
            {people && people.length > 0
              ? <DataTable columns={peopleColumns} rows={people} rowKey={(p) => p.id} caption={t("people.title")} />
              : <EmptyState icon={Users} title={t("people.empty")} description={t("people.emptyBody")} />}
          </section>
        </>
      )}
    </div>
  );
}
