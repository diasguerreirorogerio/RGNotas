"use client";

import { useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { auth, type Impersonation } from "@/lib/api";

/** Back to the customer's page in Admin → Usuários, in the admin's own session. */
function leave(authUserId: string) {
  window.location.assign(`/app/admin/users/${encodeURIComponent(authUserId)}`);
}

/**
 * "Ver como o cliente": on top of every page while the platform admin views this account. It is
 * read-only (the API refuses any change), ends by itself after 30 minutes and can be left at once.
 */
export function ImpersonationBanner({ impersonation, authUserId }: { impersonation: Impersonation; authUserId: string }) {
  const t = useTranslations("Impersonation");
  const locale = useLocale();
  const [leaving, setLeaving] = useState(false);
  const until = new Date(impersonation.expiresAt);

  // When the time is up the API is back to the admin's own session: go back with it.
  useEffect(() => {
    const ms = Math.max(0, new Date(impersonation.expiresAt).getTime() - Date.now());
    const timer = setTimeout(() => leave(authUserId), ms);
    return () => clearTimeout(timer);
  }, [authUserId, impersonation.expiresAt]);

  async function exit() {
    setLeaving(true);
    try { await auth.logout(); } catch { /* the view ends on its own anyway */ }
    leave(authUserId);
  }

  return (
    <div role="status" className="banner banner-warn mb-5 flex flex-wrap items-center gap-3">
      <Eye aria-hidden size={16} className="shrink-0" />
      <p className="min-w-0 flex-1">
        {t("viewing", { until: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(until) })}
        {impersonation.reason && <span className="block text-[12.5px] opacity-80">{t("reason", { reason: impersonation.reason })}</span>}
      </p>
      <Button variant="secondary" size="sm" loading={leaving} onClick={() => void exit()}>{t("exit")}</Button>
    </div>
  );
}
