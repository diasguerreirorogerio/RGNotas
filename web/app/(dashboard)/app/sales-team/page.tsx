"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Users } from "lucide-react";
import { AppTab } from "@/components/sales-team/app-tab";
import { CustomersTab } from "@/components/sales-team/customers-tab";
import { PhotosTab } from "@/components/sales-team/photos-tab";
import { ResultsTab } from "@/components/sales-team/results-tab";
import { DataTableSkeleton } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const TABS = ["results", "customers", "photos", "app"] as const;

/** Equipe de vendas: the panel's side of the sales app (RG Vendas). */
export default function SalesTeamPage() {
  const t = useTranslations("SalesTeam");
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const allowed = can("field_sales.manage");
  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [tab, setTab] = useState<(typeof TABS)[number]>("results");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => (list.some((c) => c.id === current) ? current : list[0]?.id ?? "")); setError(null); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment, allowed]);

  if (!allowed) return <EmptyState title={t("title")} description={t("noPermission")} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {companies && companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}
      <div role="tablist" aria-label={t("tabs")} className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={tab === key ? "-mb-px border-b-2 border-accent px-3 py-2 text-[14px] font-medium text-text" : "-mb-px border-b-2 border-transparent px-3 py-2 text-[14px] text-text-3 hover:text-text"}>
            {t(`tab.${key}`)}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      <div role="tabpanel">
        {tab === "app" ? <AppTab /> : companies === null ? <DataTableSkeleton label={t("loading")} /> : !companyId ? (!error && <EmptyState icon={Users} title={t("noCompany")} />)
          : tab === "results" ? <ResultsTab key={companyId} companyId={companyId} />
          : tab === "customers" ? <CustomersTab key={companyId} companyId={companyId} />
          : <PhotosTab key={companyId} companyId={companyId} />}
      </div>
    </div>
  );
}
