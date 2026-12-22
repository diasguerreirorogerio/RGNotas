"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Contact } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { salesTeam as api, salespeople, type SalesCustomer, type Salesperson } from "@/lib/api";
import { formatDate } from "@/lib/i18n-helpers";
import { formatBrl } from "@/lib/platform-admin";
import { WEEKDAYS, filterCustomers } from "@/lib/sales-team";
import { useApiErrorText } from "@/lib/use-api-error";

const PAGE = 50;

/** Carteira: who takes care of each customer, on which days and in which order they are visited. */
export function CustomersTab({ companyId }: { companyId: string }) {
  const t = useTranslations("SalesTeam");
  const locale = useLocale();
  const toast = useToast();
  const apiError = useApiErrorText();
  const [people, setPeople] = useState<Salesperson[]>([]);
  const [customers, setCustomers] = useState<SalesCustomer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [owner, setOwner] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([salespeople.list(companyId, controller.signal), api.customers(companyId, controller.signal)])
      .then(([list, all]) => { setPeople(list.filter((p) => p.active)); setCustomers(all); setError(null); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCustomers([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const found = useMemo(() => filterCustomers(customers ?? [], text, owner), [customers, text, owner]);

  async function save(customer: SalesCustomer, patch: Partial<Pick<SalesCustomer, "salespersonId" | "weekdays" | "position">>) {
    const next = { ...customer, ...patch };
    if (next.salespersonId === null) { next.weekdays = 0; next.position = 0; }
    setBusy(customer.taxId);
    try {
      await api.assign(companyId, customer.taxId, { salespersonId: next.salespersonId, weekdays: next.weekdays, position: next.position });
      setCustomers((all) => all?.map((c) => (c.taxId === customer.taxId ? next : c)) ?? null);
      if ("salespersonId" in patch) toast.success(t("customers.saved"));
    } catch (cause) { toast.error(apiError(cause, t("actionFailed"))); }
    finally { setBusy(null); }
  }

  if (!customers) return <DataTableSkeleton label={t("loading")} />;

  const columns: Column<SalesCustomer>[] = [
    {
      id: "customer", header: t("customers.customer"), primary: true,
      cell: (c) => (
        <span className="flex flex-col">
          <span className="font-medium text-text">{c.name}</span>
          <span className="text-[12.5px] text-text-3">{[c.address?.city, c.lastPurchaseAt ? `${t("customers.last")}: ${formatDate(c.lastPurchaseAt, locale)}` : t("customers.never")].filter(Boolean).join(" · ")}</span>
          {c.overdueCents > 0 && <span className="text-[12.5px] text-danger">{t("customers.overdue", { amount: formatBrl(c.overdueCents, locale) })}</span>}
        </span>
      ),
    },
    {
      id: "owner", header: t("customers.owner"),
      cell: (c) => (
        <Select className="min-w-[160px]" aria-label={t("customers.ownerFor", { name: c.name })} value={c.salespersonId ?? ""} disabled={busy === c.taxId} onChange={(e) => void save(c, { salespersonId: e.target.value || null })}>
          <option value="">{t("customers.none")}</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      ),
    },
    {
      id: "days", header: t("customers.days"),
      cell: (c) => c.salespersonId === null ? null : (
        <span className="flex flex-wrap gap-1">
          {WEEKDAYS.map((day) => {
            const on = (c.weekdays & day.bit) !== 0;
            return (
              <button key={day.key} type="button" aria-pressed={on} disabled={busy === c.taxId} aria-label={t("customers.dayFor", { day: t(`day.${day.key}`), name: c.name })} onClick={() => void save(c, { weekdays: c.weekdays ^ day.bit })}
                className={on ? "min-h-8 rounded-md bg-accent px-2 text-[12.5px] font-medium text-white" : "min-h-8 rounded-md border border-border-strong px-2 text-[12.5px] text-text-3 hover:text-text"}>
                {t(`day.${day.key}`)}
              </button>
            );
          })}
        </span>
      ),
    },
    {
      id: "position", header: t("customers.position"), align: "right",
      cell: (c) => c.salespersonId === null || c.weekdays === 0 ? null : (
        <Input className="w-[72px] text-right" type="number" min={0} max={999} defaultValue={c.position} aria-label={t("customers.positionFor", { name: c.name })}
          onBlur={(e) => { const value = Math.min(999, Math.max(0, Math.round(Number(e.target.value) || 0))); if (value !== c.position) void save(c, { position: value }); }} />
      ),
    },
  ];

  return (
    <section className="flex flex-col gap-3" aria-label={t("tab.customers")}>
      <div className="flex flex-wrap gap-3 text-[13px]">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1"><span className="text-text-3">{t("customers.search")}</span><Input type="search" value={text} onChange={(e) => { setText(e.target.value); setShown(PAGE); }} /></label>
        <label className="flex w-[220px] flex-col gap-1"><span className="text-text-3">{t("customers.owner")}</span>
          <Select value={owner} onChange={(e) => { setOwner(e.target.value); setShown(PAGE); }}>
            <option value="">{t("customers.all")}</option>
            <option value="none">{t("customers.none")}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </label>
      </div>
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {found.length ? <DataTable columns={columns} rows={found.slice(0, shown)} rowKey={(c) => c.taxId} caption={t("tab.customers")} /> : !error && <EmptyState icon={Contact} title={t("customers.empty")} />}
      {found.length > shown && <Button variant="ghost" className="self-center" onClick={() => setShown((n) => n + PAGE)}>{t("customers.more")}</Button>}
      <p className="text-[12.5px] text-text-4">{t("customers.hint")}</p>
    </section>
  );
}
