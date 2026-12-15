"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { platformAdmin, type PlatformEmail, type PlatformEmailStatus } from "@/lib/platform-admin";

const STATUSES: PlatformEmailStatus[] = ["queued", "sent", "failed"];
const BADGE: Record<PlatformEmailStatus, BadgeVariant> = { queued: "warn", sent: "accent", failed: "danger" };
const SEARCH_DELAY_MS = 300;

export default function AdminEmailsPage() {
  const t = useTranslations("Admin.emails");
  const tc = useTranslations("Admin.common");
  const locale = useLocale();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<PlatformEmailStatus | "">("");
  // The answer for one filter (`key`); while it is not the current filter's, the table shows the skeleton.
  const [result, setResult] = useState<{ key: string; rows: PlatformEmail[]; failed: boolean } | null>(null);
  const key = `${status}|${query}`;
  const loading = result?.key !== key;
  const rows = result?.rows ?? [];
  const failed = result?.failed ?? false;

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    const current = `${status}|${query}`;
    platformAdmin.emails({ q: query || undefined, status: status || undefined, limit: 200 }, controller.signal).then(
      (items) => setResult({ key: current, rows: items, failed: false }),
      () => { if (!controller.signal.aborted) setResult({ key: current, rows: [], failed: true }); },
    );
    return () => controller.abort();
  }, [query, status]);

  const columns: Column<PlatformEmail>[] = [
    { id: "when", header: t("columns.when"), primary: true, cell: (e) => new Date(e.createdAt).toLocaleString(locale === "pt" ? "pt-BR" : "en-US") },
    { id: "recipient", header: t("columns.recipient"), cell: (e) => e.recipient },
    { id: "subject", header: t("columns.subject"), cell: (e) => e.subject ?? <span className="text-text-3">{t("noSubject")}</span> },
    { id: "kind", header: t("columns.kind"), cell: (e) => <code>{e.kind}</code> },
    { id: "status", header: t("columns.status"), cell: (e) => <Badge variant={BADGE[e.status]}>{t(`status.${e.status}`)}</Badge> },
    { id: "attempts", header: t("columns.attempts"), cell: (e) => e.attempts },
    { id: "error", header: t("columns.error"), cell: (e) => e.error ?? "—" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("description")} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <Input type="search" aria-label={t("search")} placeholder={t("search")} value={search} onChange={(event) => setSearch(event.target.value)} maxLength={320} className="sm:max-w-sm" />
        <Select aria-label={t("statusFilter")} value={status} onChange={(event) => setStatus(event.target.value as PlatformEmailStatus | "")} className="sm:w-48">
          <option value="">{t("allStatuses")}</option>
          {STATUSES.map((value) => <option key={value} value={value}>{t(`status.${value}`)}</option>)}
        </Select>
      </div>
      <Card className="overflow-hidden">
        {loading ? (
          <DataTableSkeleton label={t("title")} />
        ) : failed ? (
          <EmptyState tone="danger" title={tc("loadFailed")} />
        ) : rows.length === 0 ? (
          <EmptyState title={tc("empty")} />
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(e) => e.emailId} caption={t("title")} />
        )}
      </Card>
    </div>
  );
}
