"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { PlanFormModal } from "@/components/admin/plan-form-modal";
import { useBillingEnabled } from "@/lib/deployment-config-context";
import { formatBrl, platformAdmin, type PlatformPlan, type PlatformPlanSaveResult } from "@/lib/platform-admin";
import { UNLIMITED_COMPANIES } from "@/lib/plan-admin-form";
import { useApiErrorText } from "@/lib/use-api-error";

const noSubscription = () => () => undefined;

type Editing = { plan: PlatformPlan | null; key: number } | null;

function PlanCard({ plan, busy, onEdit, onToggleSale, linkBase }: { plan: PlatformPlan; busy: boolean; onEdit: () => void; onToggleSale: () => void; linkBase: string }) {
  const t = useTranslations("AdminPlans");
  const locale = useLocale();
  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US");
  const price = (cents: number | null) => (cents === null ? "—" : formatBrl(cents, locale));
  return (
    <Card className="flex flex-col gap-4 p-5" data-testid={`plan-${plan.slug}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-medium text-text">{plan.name}</h3>
            <code className="text-[12px] text-text-3">{plan.slug}</code>
          </div>
          {plan.description && <p className="mt-1 text-[13px] text-text-3">{plan.description}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {plan.sellable ? <Badge variant="accent">{t("badges.onSale")}</Badge> : <Badge variant="gray">{t("badges.offSale")}</Badge>}
            {plan.visibility === "unlisted" && <Badge variant="info">{t("badges.unlisted")}</Badge>}
            {plan.featured && <Badge variant="warn">{t("badges.featured")}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={onEdit}>{t("edit")}</Button>
          <Button variant="secondary" size="sm" loading={busy} disabled={plan.monthlyPriceCents === null && !plan.sellable} onClick={onToggleSale}>
            {plan.sellable ? t("takeOffSale") : t("putOnSale")}
          </Button>
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-[13.5px] sm:grid-cols-3">
        <div><dt className="text-text-3">{t("fields.monthly")}</dt><dd className="text-text tabular-nums">{price(plan.monthlyPriceCents)}</dd></div>
        <div>
          <dt className="text-text-3">{t("fields.annual")}</dt>
          <dd className="text-text tabular-nums">{price(plan.annualMonthlyCents)}{plan.annualDiscountPercent > 0 && <span className="ml-2 text-[12px] text-accent">−{plan.annualDiscountPercent}%</span>}</dd>
        </div>
        <div><dt className="text-text-3">{t("fields.allowance")}</dt><dd className="text-text tabular-nums">{nf.format(plan.allowance)}</dd></div>
        <div><dt className="text-text-3">{t("fields.companies")}</dt><dd className="text-text">{plan.maxActiveCompanies >= UNLIMITED_COMPANIES ? t("unlimited") : nf.format(plan.maxActiveCompanies)}</dd></div>
        <div><dt className="text-text-3">{t("fields.dailyLimit")}</dt><dd className="text-text">{plan.dailyLimit === null ? t("noLimit") : nf.format(plan.dailyLimit)}</dd></div>
        <div><dt className="text-text-3">{t("fields.support")}</dt><dd className="text-text">{t(`support.${plan.supportTier}`)}</dd></div>
      </dl>
      <p className="text-[13px] text-text-2">
        {t("subscribers", { total: plan.subscribers.total, paying: plan.subscribers.paying, complimentary: plan.subscribers.complimentary })}
      </p>
      {plan.visibility === "unlisted" && plan.sellable && (
        <p className="break-all text-[12.5px] text-text-3">{t("linkHint")} <code className="text-text-2">{`${linkBase}/app/billing?plan=${plan.slug}`}</code></p>
      )}
    </Card>
  );
}

export default function AdminPlansPage() {
  const t = useTranslations("AdminPlans");
  const apiError = useApiErrorText();
  const billingEnabled = useBillingEnabled();
  const [plans, setPlans] = useState<PlatformPlan[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const linkBase = useSyncExternalStore(noSubscription, () => window.location.origin, () => "");

  useEffect(() => {
    if (!billingEnabled) return;
    const controller = new AbortController();
    platformAdmin.plans(controller.signal).then(setPlans, () => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [billingEnabled]);

  const reload = async () => { try { setPlans(await platformAdmin.plans()); } catch { /* keep the list shown */ } };
  const saved = (result: PlatformPlanSaveResult, created: boolean) => {
    setEditing(null);
    setMessage({ kind: result.stripe === "failed" ? "error" : "ok", text: `${t(created ? "created" : "saved", { name: result.plan.name })} ${t(`stripe.${result.stripe}`)}` });
    void reload();
  };
  const toggleSale = async (plan: PlatformPlan) => {
    if (busy) return;
    setBusy(plan.slug); setMessage(null);
    try { saved(await platformAdmin.updatePlan(plan.slug, { sellable: !plan.sellable }), false); }
    catch (cause) { setMessage({ kind: "error", text: apiError(cause, t("errors.generic")) }); }
    finally { setBusy(null); }
  };

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {billingEnabled && plans && <Button variant="accent" onClick={() => setEditing({ plan: null, key: Date.now() })}>{t("new")}</Button>}
    </div>
  );

  if (!billingEnabled)
    return (<div className="flex flex-col gap-6">{header}<Card className="p-5 text-[13.5px] text-text-2">{t("billingDisabled")}</Card></div>);
  if (loadFailed)
    return (<div className="flex flex-col gap-6">{header}<Card className="p-5 text-[13.5px] text-danger">{t("loadFailed")}</Card></div>);
  if (!plans)
    return (<div className="flex flex-col gap-6" aria-busy="true">{header}<Skeleton className="h-[220px] rounded-[12px]" /></div>);

  return (
    <div className="flex flex-col gap-6">
      {header}
      <Card className="p-4 text-[13px] leading-relaxed text-text-2">{t("howItWorks")}</Card>
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-[13.5px] text-danger" : "text-[13.5px] text-accent"}>{message.text}</p>}
      <div className="flex flex-col gap-4">
        {plans.map((plan) => (
          <PlanCard key={plan.slug} plan={plan} busy={busy === plan.slug} linkBase={linkBase} onEdit={() => setEditing({ plan, key: Date.now() })} onToggleSale={() => void toggleSale(plan)} />
        ))}
      </div>
      {editing && (
        <PlanFormModal key={editing.key} plan={editing.plan} open onClose={() => setEditing(null)} onSaved={(result) => saved(result, editing.plan === null)} />
      )}
    </div>
  );
}
