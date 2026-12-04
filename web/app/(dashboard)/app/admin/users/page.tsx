"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { GrantCreditsButton } from "@/components/admin/grant-credits-button";
import { Field } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useBillingEnabled } from "@/lib/deployment-config-context";
import { formatDate } from "@/lib/i18n-helpers";
import { PLATFORM_USER_FILTERS, platformAdmin, type PlatformUserFilter, type PlatformUserRow } from "@/lib/platform-admin";
import { usersCsv } from "@/lib/users-csv";
import { Badge } from "@/components/ui/badge";
import { useApiErrorText } from "@/lib/use-api-error";

const PAGE_SIZE = 50;
/** The export walks the pages; a safety stop for a huge base. */
const EXPORT_MAX_PAGES = 400;
const TYPING_PAUSE_MS = 300;

/** Platform admin: every user of the platform, with search and cursor pagination. */
export default function AdminUsersPage() {
  const t = useTranslations("Admin.users");
  const tc = useTranslations("Admin.common");
  const tg = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const billingEnabled = useBillingEnabled();

  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<PlatformUserRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PlatformUserFilter | "">("");
  const [exporting, setExporting] = useState(false);

  const termRef = useRef("");

  // The search runs when the typing stops, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = search.trim();
      if (next === termRef.current) return;
      // A new term drops the old rows and cursor right away, so they never pair with it.
      termRef.current = next;
      setRows([]);
      setNextCursor(null);
      setLoadingMore(false);
      setError(null);
      setLoading(true);
      setTerm(next);
    }, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  // One controller per search term: a new term aborts the previous load and any pending "load more".
  const controllerRef = useRef<AbortController | null>(null);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    loadingMoreRef.current = false;
    platformAdmin.users({ limit: PAGE_SIZE, ...(term ? { search: term } : {}), ...(filter ? { filter } : {}) }, controller.signal)
      .then((page) => { if (controller.signal.aborted) return; setRows(page.items); setNextCursor(page.hasMore ? page.nextCursor : null); setError(null); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(apiError(cause, tc("loadFailed"))); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, filter, revision]);

  const changeFilter = (next: PlatformUserFilter | "") => {
    setRows([]); setNextCursor(null); setLoadingMore(false); setError(null); setLoading(true); setFilter(next);
  };

  /** Every user that matches the search and the filter, as a CSV download. */
  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true); setError(null);
    try {
      const all: PlatformUserRow[] = [];
      let cursor: string | undefined;
      for (let pageNo = 0; pageNo < EXPORT_MAX_PAGES; pageNo++) {
        const page = await platformAdmin.users({ limit: PAGE_SIZE, ...(cursor ? { cursor } : {}), ...(term ? { search: term } : {}), ...(filter ? { filter } : {}) });
        all.push(...page.items);
        if (!page.hasMore || !page.nextCursor) break;
        cursor = page.nextCursor;
      }
      const url = URL.createObjectURL(new Blob([usersCsv(all)], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `usuarios-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (cause) { setError(apiError(cause, t("exportFailed"))); }
    finally { setExporting(false); }
  };

  // After a grant the list is loaded again so the row's balance is current.
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  const loadMore = useCallback(async () => {
    const controller = controllerRef.current;
    if (!nextCursor || !controller || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await platformAdmin.users({ limit: PAGE_SIZE, cursor: nextCursor, ...(term ? { search: term } : {}), ...(filter ? { filter } : {}) }, controller.signal);
      if (controller.signal.aborted) return;
      setRows((current) => [...current, ...page.items]);
      setNextCursor(page.hasMore ? page.nextCursor : null);
    } catch (cause) { if (!controller.signal.aborted) setError(apiError(cause, tc("loadFailed"))); }
    finally { setLoadingMore(false); if (!controller.signal.aborted) loadingMoreRef.current = false; }
  }, [nextCursor, term, filter, apiError, tc]);

  const date = (value: string | null) => (value ? formatDate(value, locale) : "—");
  const columns: Column<PlatformUserRow>[] = [
    {
      id: "email", header: t("columns.email"), primary: true,
      cell: (u) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Link href={`/app/admin/users/${u.id}`} className="font-medium text-text underline-offset-2 hover:underline">{u.email}</Link>
          {u.suspended && <Badge variant="danger">{t("suspended")}</Badge>}
        </span>
      ),
    },
    { id: "name", header: t("columns.name"), cell: (u) => <Link href={`/app/admin/users/${u.id}`} className="text-text-2 underline-offset-2 hover:underline">{u.name}</Link> },
    { id: "signedUpAt", header: t("columns.signedUpAt"), hideOnMobile: true, cell: (u) => <span className="text-[13px] text-text-3">{date(u.createdAt)}</span> },
    ...(billingEnabled ? [{
      id: "plan", header: t("columns.plan"),
      cell: (u: PlatformUserRow) => <span className="text-[13px] text-text-2">{u.planSlug ?? t("noPlan")}</span>,
    }] : []),
    { id: "invoicesMonth", header: t("columns.invoicesMonth"), align: "right" as const, cell: (u) => <span className="tabular-nums">{u.liveInvoicesThisMonth}</span> },
    ...(billingEnabled ? [{
      id: "avulsoBalance", header: t("columns.avulsoBalance"), align: "right" as const,
      cell: (u: PlatformUserRow) => <span className="tabular-nums">{u.avulsoBalance}</span>,
    }] : []),
    { id: "companies", header: t("columns.companies"), align: "right" as const, hideOnMobile: true, cell: (u) => <span className="tabular-nums">{u.companiesCount}</span> },
    { id: "lastActivity", header: t("columns.lastActivity"), hideOnMobile: true, cell: (u) => <span className="text-[13px] text-text-4">{date(u.lastActivityAt)}</span> },
    ...(billingEnabled ? [{
      id: "actions", header: t("columns.actions"), action: true,
      cell: (u: PlatformUserRow) => u.tenantId
        ? <GrantCreditsButton tenantId={u.tenantId} email={u.email} onGranted={refresh} label={t("giveNotes")} size="sm" />
        : null,
    }] : []),
  ];

  const empty = !loading && rows.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} />

      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("searchLabel")}>
          {(c) => (
            <input {...c} type="search" className="field w-full sm:w-[340px]" placeholder={t("searchPlaceholder")} value={search} onChange={(event) => setSearch(event.target.value)} autoComplete="off" spellCheck={false} />
          )}
        </Field>
        <Field label={t("filterLabel")}>
          {(c) => (
            <select {...c} className="field w-full sm:w-[240px]" value={filter} onChange={(event) => changeFilter(event.target.value as PlatformUserFilter | "")}>
              <option value="">{t("filters.all")}</option>
              {PLATFORM_USER_FILTERS.filter((f) => billingEnabled || (f !== "paying" && f !== "free" && f !== "plan_expiring")).map((f) => <option key={f} value={f}>{t(`filters.${f}`)}</option>)}
            </select>
          )}
        </Field>
        <Button variant="secondary" onClick={() => void exportCsv()} loading={exporting}>{t("export")}</Button>
      </div>

      {error && <p role="alert" className="banner banner-danger">{error}</p>}

      {loading ? <DataTableSkeleton label={tg("loading")} /> : empty ? (
        <EmptyState icon={Users} title={t("noResults")} />
      ) : (
        <>
          <DataTable columns={columns} rows={rows} rowKey={(u) => u.id} caption={t("title")} />
          {nextCursor && <Button variant="ghost" onClick={() => void loadMore()} loading={loadingMore}>{tc("loadMore")}</Button>}
        </>
      )}
    </div>
  );
}
