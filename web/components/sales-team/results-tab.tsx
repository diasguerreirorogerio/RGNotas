"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { salesTeam as api, salespeople, type SalesTeamLine, type SalesVisit } from "@/lib/api";
import { formatBrl } from "@/lib/platform-admin";
import { parsePercent, thisMonth } from "@/lib/salespeople";
import { parseGoal } from "@/lib/sales-team";
import { useApiErrorText } from "@/lib/use-api-error";

const cents = (amount: string) => Math.round(Number(amount) * 100);
const amountText = (value: number | null) => (value === null ? "" : (value / 100).toFixed(2).replace(".", ","));

/** What each salesperson sold in the month, against the goal, and the visits that ended without a sale. */
export function ResultsTab({ companyId }: { companyId: string }) {
  const t = useTranslations("SalesTeam");
  const locale = useLocale();
  const toast = useToast();
  const apiError = useApiErrorText();
  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState<{ lines: SalesTeamLine[]; visits: SalesVisit[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SalesTeamLine | null>(null);
  const [form, setForm] = useState({ email: "", discount: "", goal: "" });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const value = await api.results(companyId, month, signal);
      if (!signal?.aborted) { setData(value); setError(null); }
    } catch (cause) { if (!signal?.aborted) { setData({ lines: [], visits: [] }); setError(apiError(cause, t("loadFailed"))); } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, month]);

  useEffect(() => {
    const controller = new AbortController();
    // The state is set after the answer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function open(line: SalesTeamLine) {
    setForm({ email: line.memberEmail ?? "", discount: line.maxDiscountPercent?.replace(".", ",") ?? "", goal: amountText(line.monthlyGoalCents) });
    setFormError(null);
    setEditing(line);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const discount = form.discount.trim() ? parsePercent(form.discount) : undefined;
    const goal = parseGoal(form.goal);
    if (discount === null || goal === null) { setFormError(t("settings.invalid")); return; }
    setSaving(true);
    try {
      await salespeople.update(companyId, editing.salespersonId, {
        name: editing.name, commissionPercent: Number(editing.commissionPercent),
        memberEmail: form.email.trim() || null, maxDiscountPercent: discount ?? null, monthlyGoalCents: goal ?? null,
      });
      toast.success(t("settings.saved"));
      setEditing(null);
      await load();
    } catch (cause) { setFormError(apiError(cause, t("actionFailed"))); }
    finally { setSaving(false); }
  }

  if (!data) return <DataTableSkeleton label={t("loading")} />;
  const money = (value: number) => formatBrl(value, locale);
  const names = new Map(data.lines.map((line) => [line.salespersonId, line.name]));

  const columns: Column<SalesTeamLine>[] = [
    {
      id: "name", header: t("results.name"), primary: true,
      cell: (l) => <span className="flex flex-col"><span className="font-medium text-text">{l.name}</span><span className="text-[12.5px] text-text-3">{l.memberEmail ?? t("results.noAccess")}</span>{l.memberEmail && l.maxDiscountPercent === null && <span className="text-[12.5px] text-warn">{t("results.noLimit")}</span>}</span>,
    },
    { id: "sold", header: t("results.sold"), align: "right", cell: (l) => <span className="flex flex-col items-end"><span className="font-medium tabular-nums text-text">{money(l.soldCents)}</span><span className="text-[12.5px] text-text-3">{t("results.orders", { count: l.orders })}</span></span> },
    {
      id: "goal", header: t("results.goal"),
      cell: (l) => {
        if (!l.monthlyGoalCents) return <span className="text-[13px] text-text-4">{t("results.noGoal")}</span>;
        const percent = Math.round((l.soldCents / l.monthlyGoalCents) * 100);
        return (
          <span className="flex min-w-[130px] flex-col gap-1">
            <span className="flex justify-between gap-2 text-[12.5px] tabular-nums text-text-2"><span>{percent}%</span><span>{money(l.monthlyGoalCents)}</span></span>
            <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-active"><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, percent)}%` }} /></span>
          </span>
        );
      },
    },
    { id: "commission", header: t("results.commission"), align: "right", cell: (l) => <span className="tabular-nums">{money(cents(l.commission))}</span> },
    { id: "visits", header: t("results.visits"), align: "right", cell: (l) => <span className="tabular-nums">{l.visits}</span> },
    { id: "customers", header: t("results.customers"), align: "right", cell: (l) => <span className="tabular-nums">{l.customers}</span> },
    { id: "actions", header: t("results.actions"), action: true, align: "right", cell: (l) => <Button size="sm" variant="ghost" onClick={() => open(l)} aria-label={t("results.configureFor", { name: l.name })}>{t("results.configure")}</Button> },
  ];
  const visitColumns: Column<SalesVisit>[] = [
    { id: "customer", header: t("visits.customer"), primary: true, cell: (v) => <span className="flex flex-col"><span className="font-medium text-text">{v.customerName}</span><span className="text-[12.5px] text-text-3">{names.get(v.salespersonId)}</span></span> },
    { id: "reason", header: t("visits.reason"), cell: (v) => <span className="text-[13.5px] text-text-2">{t(`outcome.${v.outcome}`)}{v.note ? `: ${v.note}` : ""}</span> },
    { id: "when", header: t("visits.when"), align: "right", cell: (v) => <span className="tabular-nums text-[13px] text-text-3">{new Date(v.visitedAt).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</span> },
  ];

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3" aria-label={t("tab.results")}>
        <label className="flex flex-col gap-1 self-start text-[13px]"><span className="text-text-3">{t("results.month")}</span><Input type="month" value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} /></label>
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        {data.lines.length ? (
          <>
            <DataTable columns={columns} rows={data.lines} rowKey={(l) => l.salespersonId} caption={t("tab.results")} />
            <p className="text-right text-[13px] text-text-2">{t("results.total", { total: money(data.lines.reduce((sum, l) => sum + l.soldCents, 0)) })}</p>
            <p className="text-[12.5px] text-text-4">{t("results.hint")}</p>
          </>
        ) : !error && (
          <EmptyState icon={Users} title={t("results.empty")} description={t("results.emptyBody")} action={<Link className="btn btn-secondary" href="/app/pos/salespeople">{t("results.openPeople")}</Link>} />
        )}
      </section>
      {data.lines.length > 0 && (
        <section className="flex flex-col gap-3" aria-label={t("visits.title")}>
          <h2 className="text-[17px] font-semibold text-text">{t("visits.title")}</h2>
          {data.visits.length ? <DataTable columns={visitColumns} rows={data.visits} rowKey={(v) => v.id} caption={t("visits.title")} /> : <p className="text-[13px] text-text-3">{t("visits.empty")}</p>}
        </section>
      )}
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={t("settings.title", { name: editing?.name ?? "" })}>
        <form className="flex flex-col gap-4" onSubmit={(event) => void save(event)}>
          <Field label={t("settings.email")} hint={t("settings.emailHint")}>{(c) => <Input {...c} type="email" value={form.email} maxLength={254} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
          <Field label={t("settings.discount")} hint={t("settings.discountHint")}>{(c) => <Input {...c} inputMode="decimal" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} />}</Field>
          <Field label={t("settings.goal")} hint={t("settings.goalHint")}>{(c) => <Input {...c} inputMode="decimal" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} />}</Field>
          {formError && <p role="alert" className="text-[13px] text-danger">{formError}</p>}
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>{t("settings.cancel")}</Button><Button type="submit" loading={saving}>{t("settings.save")}</Button></div>
        </form>
      </Modal>
    </div>
  );
}
