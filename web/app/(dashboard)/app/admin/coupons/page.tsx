"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { CouponFormModal } from "@/components/admin/coupon-form-modal";
import { useBillingEnabled } from "@/lib/deployment-config-context";
import { formatBrl, platformAdmin, type PlatformCoupon } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

type Editing = { coupon: PlatformCoupon | null; key: number } | null;
type PlanName = { slug: string; name: string };

function CouponCard({ coupon, plans, busy, onEdit, onToggle }: { coupon: PlatformCoupon; plans: PlanName[]; busy: boolean; onEdit: () => void; onToggle: () => void }) {
  const t = useTranslations("AdminCoupons");
  const locale = useLocale();
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale === "pt" ? "pt-BR" : "en-US", { timeZone: "America/Sao_Paulo" });
  const discount = coupon.percentOff !== null ? `${coupon.percentOff}%` : formatBrl(coupon.amountOffCents ?? 0, locale);
  const planNames = coupon.planSlugs.map((slug) => plans.find((p) => p.slug === slug)?.name ?? slug);
  return (
    <Card className="flex flex-col gap-3 p-5" data-testid={`coupon-${coupon.code}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <code className="text-[15px] font-medium text-text">{coupon.code}</code>
            <span className="text-[14px] text-accent">−{discount}</span>
          </div>
          {coupon.description && <p className="mt-1 text-[13px] text-text-3">{coupon.description}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {coupon.active ? <Badge variant="accent">{t("badges.active")}</Badge> : <Badge variant="gray">{t("badges.inactive")}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={onEdit}>{t("edit")}</Button>
          <Button variant="secondary" size="sm" loading={busy} onClick={onToggle}>{coupon.active ? t("deactivate") : t("activate")}</Button>
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-[13.5px] sm:grid-cols-4">
        <div><dt className="text-text-3">{t("fields.plans")}</dt><dd className="text-text">{planNames.length ? planNames.join(", ") : t("allPlans")}</dd></div>
        <div><dt className="text-text-3">{t("fields.cycles")}</dt><dd className="text-text">{t(`cycles.${coupon.cycles}`)}</dd></div>
        <div><dt className="text-text-3">{t("fields.uses")}</dt><dd className="text-text tabular-nums">{coupon.maxRedemptions === null ? coupon.redemptions : `${coupon.redemptions} / ${coupon.maxRedemptions}`}</dd></div>
        <div><dt className="text-text-3">{t("fields.expiresOn")}</dt><dd className="text-text">{coupon.expiresAt ? date(coupon.expiresAt) : t("noExpiry")}</dd></div>
      </dl>
    </Card>
  );
}

export default function AdminCouponsPage() {
  const t = useTranslations("AdminCoupons");
  const apiError = useApiErrorText();
  const billingEnabled = useBillingEnabled();
  const [coupons, setCoupons] = useState<PlatformCoupon[] | null>(null);
  const [plans, setPlans] = useState<PlanName[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!billingEnabled) return;
    const controller = new AbortController();
    platformAdmin.coupons(controller.signal).then(setCoupons, () => { if (!controller.signal.aborted) setLoadFailed(true); });
    platformAdmin.plans(controller.signal).then((list) => setPlans(list.map((p) => ({ slug: p.slug, name: p.name }))), () => { /* names fall back to slugs */ });
    return () => controller.abort();
  }, [billingEnabled]);

  const reload = async () => { try { setCoupons(await platformAdmin.coupons()); } catch { /* keep the list shown */ } };
  const saved = (coupon: PlatformCoupon, created: boolean) => {
    setEditing(null);
    setMessage({ kind: "ok", text: t(created ? "created" : "saved", { code: coupon.code }) });
    void reload();
  };
  const toggle = async (coupon: PlatformCoupon) => {
    if (busy) return;
    setBusy(coupon.id); setMessage(null);
    try { saved(await platformAdmin.updateCoupon(coupon.id, { active: !coupon.active }), false); }
    catch (cause) { setMessage({ kind: "error", text: apiError(cause, t("errors.generic")) }); }
    finally { setBusy(null); }
  };

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {billingEnabled && coupons && <Button variant="accent" onClick={() => setEditing({ coupon: null, key: Date.now() })}>{t("new")}</Button>}
    </div>
  );

  if (!billingEnabled)
    return (<div className="flex flex-col gap-6">{header}<Card className="p-5 text-[13.5px] text-text-2">{t("billingDisabled")}</Card></div>);
  if (loadFailed)
    return (<div className="flex flex-col gap-6">{header}<Card className="p-5 text-[13.5px] text-danger">{t("loadFailed")}</Card></div>);
  if (!coupons)
    return (<div className="flex flex-col gap-6" aria-busy="true">{header}<Skeleton className="h-[160px] rounded-[12px]" /></div>);

  return (
    <div className="flex flex-col gap-6">
      {header}
      <Card className="p-4 text-[13px] leading-relaxed text-text-2">{t("howItWorks")}</Card>
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-[13.5px] text-danger" : "text-[13.5px] text-accent"}>{message.text}</p>}
      {coupons.length === 0 ? (
        <Card className="p-5 text-[13.5px] text-text-3">{t("empty")}</Card>
      ) : (
        <div className="flex flex-col gap-4">
          {coupons.map((coupon) => (
            <CouponCard key={coupon.id} coupon={coupon} plans={plans} busy={busy === coupon.id} onEdit={() => setEditing({ coupon, key: Date.now() })} onToggle={() => void toggle(coupon)} />
          ))}
        </div>
      )}
      {editing && (
        <CouponFormModal key={editing.key} coupon={editing.coupon} plans={plans} open onClose={() => setEditing(null)} onSaved={(coupon) => saved(coupon, editing.coupon === null)} />
      )}
    </div>
  );
}
