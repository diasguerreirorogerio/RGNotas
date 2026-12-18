"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { BellOff, BellRing, Check, MessageCircle, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { receivables as api, type Receivable, type ReceivableFilter, type ReceivableList } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/i18n-helpers";
import { formatBrl } from "@/lib/platform-admin";
import { RECEIVABLE_TABS, noteHref, noteLabel } from "@/lib/receivables";
import { useApiErrorText } from "@/lib/use-api-error";
import { whatsappUrl } from "@/lib/whatsapp";

const PAGE_SIZE = 50;
const TYPING_PAUSE_MS = 300;
const day = (iso: string) => `${iso}T12:00:00`;

/** Contas a receber: what the notes still have to receive, and what was received. */
export default function ReceivablesPage() {
  const t = useTranslations("Receivables");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const toast = useToast();
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const canEdit = can("nfse.invoices.issue") || can("nfe.documents.issue");

  const [tab, setTab] = useState<ReceivableFilter>("open");
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<ReceivableList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [paying, setPaying] = useState<Receivable | null>(null);
  const [paidAt, setPaidAt] = useState("");
  const [cancelling, setCancelling] = useState<Receivable | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => { setTerm(search.trim()); setPage(0); }, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    api.list({ filter: tab, search: term || undefined, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((value) => { if (active) { setData(value); setError(null); } })
      .catch((cause: unknown) => { if (active) setError(apiError(cause, t("loadFailed"))); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // The receivables belong to the environment in use: reload when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, term, page, fiscalEnvironment, revision]);

  const today = data?.today ?? "";
  const reload = () => setRevision((value) => value + 1);

  async function run(id: string, action: () => Promise<unknown>, done: string) {
    setBusy(id);
    try { await action(); toast.success(done); reload(); }
    catch (cause) { toast.error(apiError(cause, t("failed"))); reload(); }
    finally { setBusy(null); }
  }

  function openPay(row: Receivable) { setPaidAt(today); setPaying(row); }
  async function confirmPay() {
    if (!paying) return;
    const row = paying;
    setPaying(null);
    await run(row.id, () => api.markPaid(row.id, paidAt && paidAt !== today ? paidAt : undefined), t("markedPaid"));
  }
  async function confirmCancel() {
    if (!cancelling) return;
    const row = cancelling;
    setCancelling(null);
    await run(row.id, () => api.cancel(row.id), t("cancelled"));
  }

  function reminderText(row: Receivable): string {
    const name = row.customerName?.trim().split(/\s+/)[0];
    const pixValid = row.pix && (!row.pix.expiresAt || row.pix.expiresAt > new Date().toISOString());
    return t(row.overdue ? "whatsappOverdue" : "whatsappReminder", {
      greeting: name ? t("greetingName", { name }) : t("greeting"),
      note: noteLabel(row),
      amount: formatBrl(row.amountCents, locale),
      due: formatDate(day(row.dueDate), locale),
    }) + (pixValid ? `\n\n${t("whatsappPix", { link: row.pix!.paymentLink ?? "", code: row.pix!.brCode })}` : "");
  }

  function status(row: Receivable) {
    if (row.status === "paid") return <Badge variant="accent">{t(row.paidVia === "pix" ? "status.paidPix" : row.paidVia === "boleto" ? "status.paidBoleto" : "status.paid")}</Badge>;
    if (row.status === "cancelled") return <Badge variant="gray">{t("status.cancelled")}</Badge>;
    if (row.overdue) return <Badge variant="danger">{t("status.overdue")}</Badge>;
    return <Badge variant="warn">{row.dueDate === today ? t("status.dueToday") : t("status.open")}</Badge>;
  }

  const columns: Column<Receivable>[] = [
    {
      id: "note", header: t("columns.note"), primary: true,
      cell: (r) => (
        <span className="flex flex-col">
          <Link href={noteHref(r)} className="font-medium text-text hover:underline">{noteLabel(r)}</Link>
          <span className="text-[13px] text-text-3">{r.customerName ?? t("noCustomer")}</span>
        </span>
      ),
    },
    { id: "amount", header: t("columns.amount"), align: "right", cell: (r) => <span className="tabular-nums text-text">{formatBrl(r.amountCents, locale)}</span> },
    {
      id: "due", header: t("columns.due"),
      cell: (r) => (
        <span className="flex flex-col text-[13px]">
          <span className="tabular-nums text-text-2">{formatDate(day(r.dueDate), locale)}</span>
          {r.status === "paid" && r.paidAt && <span className="text-text-4">{t("paidOn", { date: formatDate(r.paidAt, locale) })}</span>}
        </span>
      ),
    },
    {
      id: "status", header: t("columns.status"),
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          {status(r)}
          {r.status === "open" && <span className="text-[12px] text-text-4">{r.pix ? t("withPix") : t("withoutPix")}</span>}
        </span>
      ),
    },
    ...(canEdit ? [{
      id: "actions", header: t("columns.actions"), action: true, align: "right" as const,
      cell: (r: Receivable) => r.status !== "open" ? null : (
        <span className="flex flex-wrap justify-end gap-1">
          <Button variant="ghost" disabled={busy === r.id} onClick={() => openPay(r)} aria-label={t("markPaidFor", { note: noteLabel(r) })}><Check size={15} aria-hidden /> {t("markPaid")}</Button>
          <a href={whatsappUrl(null, reminderText(r))} target="_blank" rel="noopener noreferrer" className="btn btn-ghost" aria-label={t("whatsappFor", { note: noteLabel(r) })}>
            <MessageCircle size={15} aria-hidden /> {t("whatsapp")}
          </a>
          <Button
            variant="ghost" disabled={busy === r.id || (!r.remind && !r.customerEmail)}
            title={!r.customerEmail ? t("remindNeedsEmail") : undefined}
            aria-pressed={r.remind}
            onClick={() => void run(r.id, () => api.setRemind(r.id, !r.remind), r.remind ? t("remindOff") : t("remindOn"))}
            aria-label={t(r.remind ? "remindStopFor" : "remindStartFor", { note: noteLabel(r) })}
          >
            {r.remind ? <BellRing size={15} aria-hidden /> : <BellOff size={15} aria-hidden />} {t(r.remind ? "reminding" : "remind")}
          </Button>
          <Button variant="ghost" disabled={busy === r.id} onClick={() => setCancelling(r)} aria-label={t("cancelFor", { note: noteLabel(r) })}>{tc("cancel")}</Button>
        </span>
      ),
    }] : []),
  ];

  const summary = data?.summary;
  const cards = summary ? [
    { key: "open", value: summary.open, tone: "text-text" },
    { key: "overdue", value: summary.overdue, tone: summary.overdue.count ? "text-danger" : "text-text" },
    { key: "dueSoon", value: summary.dueSoon, tone: "text-text" },
    { key: "paidThisMonth", value: summary.paidThisMonth, tone: "text-accent" },
  ] as const : [];
  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {cards.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((card) => (
            <Card key={card.key} className="flex flex-col gap-1 p-4">
              <span className="text-[13px] text-text-3">{t(`summary.${card.key}`)}</span>
              <span className={`text-[20px] font-semibold tabular-nums ${card.tone}`}>{formatBrl(card.value.cents, locale)}</span>
              <span className="text-[12.5px] text-text-4">{t("summary.count", { count: card.value.count })}</span>
            </Card>
          ))}
        </div>
      )}
      <div role="tablist" aria-label={t("tabs")} className="flex flex-wrap gap-1 border-b border-border">
        {RECEIVABLE_TABS.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setPage(0); }}
            className={tab === key ? "-mb-px border-b-2 border-accent px-3 py-2 text-[14px] font-medium text-text" : "-mb-px border-b-2 border-transparent px-3 py-2 text-[14px] text-text-3 hover:text-text"}>
            {t(`tab.${key}`)}
          </button>
        ))}
      </div>
      <Field label={t("search.label")}>
        {(c) => <input {...c} type="search" className="field max-w-[420px]" placeholder={t("search.placeholder")} value={search} onChange={(event) => setSearch(event.target.value)} autoComplete="off" spellCheck={false} />}
      </Field>
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {loading ? <DataTableSkeleton label={tc("loading")} /> : rows.length === 0 ? (
        <EmptyState icon={Wallet} title={term ? t("empty.noMatch") : t(`empty.${tab}`)} description={term ? undefined : t("empty.body")} />
      ) : (
        <div role="tabpanel" className="flex flex-col gap-3">
          <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} caption={t("title")} rowClassName={(r) => (r.overdue ? "bg-danger-surface/40" : undefined)} />
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 text-[13px] text-text-3">
              <Button variant="ghost" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>{t("previous")}</Button>
              <span>{t("page", { page: page + 1, pages })}</span>
              <Button variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>{t("next")}</Button>
            </div>
          )}
        </div>
      )}
      <p className="text-[12.5px] text-text-4">{t("howTo")}</p>

      <Modal open={paying !== null} onClose={() => setPaying(null)} title={t("payTitle", { note: paying ? noteLabel(paying) : "" })}>
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-text-3">{t("payBody", { amount: paying ? formatBrl(paying.amountCents, locale) : "" })}</p>
          {paying?.pix && <p className="banner banner-warn">{t("payPixWarning")}</p>}
          <Field label={t("paidAt")}>
            {(c) => <input {...c} type="date" className="field max-w-[220px]" max={today} value={paidAt} onChange={(event) => setPaidAt(event.target.value)} />}
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPaying(null)}>{tc("cancel")}</Button>
            <Button variant="accent" disabled={!paidAt || paidAt > today} onClick={() => void confirmPay()}>{t("confirmPaid")}</Button>
          </div>
        </div>
      </Modal>
      <Modal open={cancelling !== null} onClose={() => setCancelling(null)} title={t("cancelTitle", { note: cancelling ? noteLabel(cancelling) : "" })}>
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-text-3">{cancelling?.pix ? t("cancelBodyPix") : t("cancelBody")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCancelling(null)}>{t("keep")}</Button>
            <Button variant="danger" onClick={() => void confirmCancel()}>{t("confirmCancel")}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
