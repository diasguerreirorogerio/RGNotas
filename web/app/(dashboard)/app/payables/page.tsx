"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Receipt } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DataTable,
  DataTableSkeleton,
  type Column,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import {
  collectAll,
  companies as companiesApi,
  payables as api,
  type Payable,
  type PayableList,
  type PayableStatus,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/i18n-helpers";
import { formatBrl } from "@/lib/platform-admin";
import { amountCents, parseAmount } from "@/lib/payables";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const TABS = ["open", "paid", "all"] as const;
type Tab = (typeof TABS)[number];
const day = (iso: string) => `${iso}T12:00:00`;
const EMPTY_FORM = {
  supplierName: "",
  description: "",
  dueDate: "",
  amount: "",
};

/** Contas a pagar: the installments of the purchase notes, and bills typed by hand. */
export default function PayablesPage() {
  const t = useTranslations("Payables");
  const locale = useLocale();
  const toast = useToast();
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const allowed = can("nfe.documents.view");
  const canEdit = can("nfe.documents.issue");

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [tab, setTab] = useState<Tab>("open");
  const [data, setData] = useState<PayableList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<typeof EMPTY_FORM | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    collectAll((cursor) =>
      companiesApi.list({ cursor, limit: 100 }, controller.signal),
    )
      .then((list) => {
        setCompanies(list);
        setCompanyId((current) => current || list[0]?.id || "");
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setCompanies([]);
          setError(apiError(cause, t("loadFailed")));
        }
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment, allowed]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!companyId) return;
      try {
        const list = await api.list(
          companyId,
          tab === "all" ? undefined : (tab as PayableStatus),
          signal,
        );
        if (!signal?.aborted) {
          setData(list);
          setError(null);
        }
      } catch (cause) {
        if (!signal?.aborted) {
          setData(null);
          setError(apiError(cause, t("loadFailed")));
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [companyId, tab],
  );

  useEffect(() => {
    const controller = new AbortController();
    // Loads on mount and on each change of company or tab; the state is set after the answer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function act(key: string, run: () => Promise<unknown>, done: string) {
    setBusy(key);
    try {
      await run();
      toast.success(done);
      await load();
    } catch (cause) {
      toast.error(apiError(cause, t("actionFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function importNotes() {
    setBusy("import");
    try {
      const result = await api.importFromPurchaseNotes(companyId);
      toast.success(
        t("import.done", { created: result.created, notes: result.notesRead }),
      );
      await load();
    } catch (cause) {
      toast.error(apiError(cause, t("actionFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    const amount = parseAmount(form.amount);
    if (!form.supplierName.trim() || !form.dueDate || amount === null) {
      setFormError(t("form.invalid"));
      return;
    }
    setFormError(null);
    setBusy("create");
    try {
      await api.create(companyId, {
        supplierName: form.supplierName.trim(),
        description: form.description.trim() || undefined,
        dueDate: form.dueDate,
        amount,
      });
      toast.success(t("form.saved"));
      setForm(null);
      await load();
    } catch (cause) {
      setFormError(apiError(cause, t("actionFailed")));
    } finally {
      setBusy(null);
    }
  }

  if (!allowed)
    return <EmptyState title={t("title")} description={t("noPermission")} />;

  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
  const money = (amount: string) => formatBrl(amountCents(amount), locale);
  const status = (p: Payable) => {
    if (p.status === "paid")
      return <Badge variant="accent">{t("status.paid")}</Badge>;
    if (p.status === "cancelled") return <Badge>{t("status.cancelled")}</Badge>;
    if (p.dueDate < today)
      return <Badge variant="danger">{t("status.overdue")}</Badge>;
    return <Badge variant="warn">{t("status.open")}</Badge>;
  };

  const columns: Column<Payable>[] = [
    {
      id: "due",
      header: t("columns.due"),
      cell: (p) => (
        <span className="text-[13px] tabular-nums text-text-2">
          {formatDate(day(p.dueDate), locale)}
        </span>
      ),
    },
    {
      id: "supplier",
      header: t("columns.supplier"),
      primary: true,
      cell: (p) => (
        <span className="flex flex-col">
          <span className="font-medium text-text">{p.supplierName}</span>
          {(p.description || p.installment) && (
            <span className="text-[13px] text-text-2">
              {[
                p.description,
                p.installment && t("installment", { number: p.installment }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </span>
      ),
    },
    {
      id: "amount",
      header: t("columns.amount"),
      align: "right",
      cell: (p) => <span className="tabular-nums">{money(p.amount)}</span>,
    },
    { id: "status", header: t("columns.status"), cell: status },
    {
      id: "actions",
      header: t("columns.actions"),
      action: true,
      align: "right",
      cell: (p) =>
        !canEdit ? null : p.status === "open" ? (
          <span className="flex justify-end gap-1">
            <Button
              size="sm"
              variant="secondary"
              loading={busy === `paid:${p.id}`}
              disabled={busy !== null}
              onClick={() =>
                void act(
                  `paid:${p.id}`,
                  () => api.markPaid(companyId, p.id),
                  t("paidDone"),
                )
              }
              aria-label={t("markPaidFor", { supplier: p.supplierName })}
            >
              {t("markPaid")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy !== null}
              onClick={() =>
                void act(
                  `cancel:${p.id}`,
                  () => api.cancel(companyId, p.id),
                  t("cancelDone"),
                )
              }
              aria-label={t("cancelFor", { supplier: p.supplierName })}
            >
              {t("cancel")}
            </Button>
          </span>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy !== null}
            onClick={() =>
              void act(
                `reopen:${p.id}`,
                () => api.reopen(companyId, p.id),
                t("reopenDone"),
              )
            }
            aria-label={t("reopenFor", { supplier: p.supplierName })}
          >
            {t("reopen")}
          </Button>
        ),
    },
  ];

  const loading =
    companies === null || (companyId !== "" && data === null && error === null);
  const cards = data
    ? ([
        {
          key: "overdue",
          value: data.summary.overdue,
          tone: data.summary.overdue.count > 0 ? "text-danger" : "text-text",
        },
        {
          key: "nextSevenDays",
          value: data.summary.nextSevenDays,
          tone:
            data.summary.nextSevenDays.count > 0 ? "text-warn" : "text-text",
        },
        { key: "open", value: data.summary.open, tone: "text-text" },
      ] as const)
    : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          canEdit && companyId ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                loading={busy === "import"}
                disabled={busy !== null}
                onClick={() => void importNotes()}
              >
                {t("import.action")}
              </Button>
              <Button
                onClick={() => {
                  setFormError(null);
                  setForm(form ? null : { ...EMPTY_FORM });
                }}
              >
                {t("form.open")}
              </Button>
            </div>
          ) : undefined
        }
      />

      {companies && companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select
              {...c}
              className="max-w-[420px]"
              value={companyId}
              onChange={(event) => {
                setData(null);
                setCompanyId(event.target.value);
              }}
            >
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.tradeName || company.legalName}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}

      {form && (
        <Card className="p-4">
          <form
            className="flex flex-wrap items-end gap-3 text-[13px]"
            onSubmit={(event) => void save(event)}
            aria-label={t("form.title")}
          >
            <label className="flex min-w-[200px] flex-1 flex-col gap-1">
              <span className="text-text-3">{t("form.supplier")}</span>
              <Input
                value={form.supplierName}
                maxLength={120}
                onChange={(e) =>
                  setForm({ ...form, supplierName: e.target.value })
                }
              />
            </label>
            <label className="flex min-w-[200px] flex-1 flex-col gap-1">
              <span className="text-text-3">{t("form.description")}</span>
              <Input
                value={form.description}
                maxLength={200}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-3">{t("form.dueDate")}</span>
              <Input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              />
            </label>
            <label className="flex w-[140px] flex-col gap-1">
              <span className="text-text-3">{t("form.amount")}</span>
              <Input
                inputMode="decimal"
                value={form.amount}
                placeholder="0,00"
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </label>
            <Button
              type="submit"
              loading={busy === "create"}
              disabled={busy !== null}
            >
              {t("form.save")}
            </Button>
            <Button variant="ghost" onClick={() => setForm(null)}>
              {t("form.close")}
            </Button>
            {formError && (
              <p role="alert" className="w-full text-danger">
                {formError}
              </p>
            )}
          </form>
        </Card>
      )}

      {companyId && data && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {cards.map((card) => (
            <Card key={card.key} className="flex flex-col gap-1 p-4">
              <span className="text-[13px] text-text-3">
                {t(`summary.${card.key}`)}
              </span>
              <span
                className={`text-[20px] font-semibold tabular-nums ${card.tone}`}
              >
                {money(card.value.total)}
              </span>
              <span className="text-[12.5px] text-text-4">
                {t("summary.count", { count: card.value.count })}
              </span>
            </Card>
          ))}
        </div>
      )}

      <div
        role="tablist"
        aria-label={t("tabs")}
        className="flex flex-wrap gap-1 border-b border-border"
      >
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setData(null);
              setTab(key);
            }}
            className={
              tab === key
                ? "-mb-px border-b-2 border-accent px-3 py-2 text-[14px] font-medium text-text"
                : "-mb-px border-b-2 border-transparent px-3 py-2 text-[14px] text-text-3 hover:text-text"
            }
          >
            {t(`tab.${key}`)}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="banner banner-danger">
          {error}
        </p>
      )}

      {loading ? (
        <DataTableSkeleton label={t("loading")} />
      ) : companies && companies.length === 0 ? (
        <EmptyState icon={Receipt} title={t("noCompany")} />
      ) : data && data.items.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title={t(`empty.${tab}`)}
          description={t("empty.body")}
        />
      ) : data ? (
        <DataTable
          columns={columns}
          rows={data.items}
          rowKey={(p) => p.id}
          caption={t("title")}
        />
      ) : null}
    </div>
  );
}
