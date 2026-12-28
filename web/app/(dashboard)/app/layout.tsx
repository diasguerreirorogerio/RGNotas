"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth";
import { onAccountSuspended, onMaintenance, type SuspensionKind } from "@/lib/api";
import { shouldResumeInvite } from "@/lib/invite-token";
import { useCompleteRegistration } from "@/lib/use-complete-registration";
import { Sidebar } from "@/components/dashboard/sidebar";
import { NoAccess } from "@/components/dashboard/no-access";
import { AccountSuspended } from "@/components/dashboard/account-suspended";
import { MaintenanceScreen } from "@/components/dashboard/maintenance-screen";
import { PlatformBanner } from "@/components/dashboard/platform-banner";
import { ImpersonationBanner } from "@/components/dashboard/impersonation-banner";
import { ProfileNamePrompt } from "@/components/profile/name-prompt";
import { canOpenPath, parentSection, permissionForPath } from "@/lib/route-permissions";
import { Topbar } from "@/components/dashboard/topbar";
import { RGNotasLogo } from "@/components/ui/rgnotas-logo";
import { PortalStatusBanner } from "@/components/dashboard/portal-status-banner";
import { CertificateExpiryBanner } from "@/components/dashboard/certificate-expiry-banner";
import { PlanPaidBanner } from "@/components/dashboard/plan-paid-banner";
import { TurnOfYearBanner } from "@/components/dashboard/turn-of-year-banner";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations();
  const { isAuthenticated, isLoading, status, refreshSession, tenantId, can, fiscalEnvironment, isPlatformAdmin, session } = useAuth();
  const impersonation = session?.impersonation ?? null;
  useCompleteRegistration();

  // The drawer is tied to the path it was opened on, so navigating closes it
  // without needing an effect.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const sidebarOpen = openAt === pathname;
  const closeSidebar = () => setOpenAt(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const pathToPage: Record<string, string> = {
    "/app": t("Overview.title"),
    "/app/companies": t("Companies.title"),
    "/app/invoices": t("Invoices.title"),
    "/app/invoices/new": t("Invoices.newTitle"),
    "/app/invoices/received": t("ReceivedNfse.title"),
    "/app/nfe": t("Nfe.title"),
    "/app/nfe/new": t("Nfe.new.title"),
    "/app/nfe/number-gaps": t("Nfe.gaps.title"),
    "/app/events": t("FiscalEvents.title"),
    "/app/pending": t("Pending.title"),
    "/app/customers": t("Customers.title"),
    "/app/receivables": t("Receivables.title"),
    "/app/payables": t("Payables.title"),
    "/app/reports": t("Reports.title"),
    "/app/products": t("Products.title"),
    "/app/products/freight": `${t("Products.title")} / ${t("Freight.title")}`,
    "/app/pos": t("Pos.title"),
    "/app/pos/closing": `${t("Pos.title")} / ${t("CashClosing.title")}`,
    "/app/pos/registers": `${t("Pos.title")} / ${t("CashRegisters.title")}`,
    "/app/pos/salespeople": `${t("Pos.title")} / ${t("Salespeople.title")}`,
    "/app/integrations": t("Integrations.title"),
    "/app/schedules": t("Schedules.title"),
    "/app/webhooks": t("Webhooks.title"),
    "/app/api-keys": t("ApiKeys.title"),
    "/app/agents": t("Agents.title"),
    "/app/billing": t("Billing.title"),
    "/app/members": t("Members.title"),
    "/app/settings": t("Settings.title"),
    "/app/admin": t("Admin.title"),
    "/app/admin/users": `${t("Admin.title")} / ${t("Admin.users.title")}`,
    "/app/admin/attention": `${t("Admin.title")} / ${t("Admin.attention.title")}`,
    "/app/admin/audit": `${t("Admin.title")} / ${t("Admin.audit.title")}`,
    "/app/admin/nonpayment": `${t("Admin.title")} / ${t("Admin.nonpayment.title")}`,
    "/app/admin/emails": `${t("Admin.title")} / ${t("Admin.emails.title")}`,
    "/app/admin/system": `${t("Admin.title")} / ${t("Admin.system.title")}`,
  };
  // A page inside a section (a company, a note) shows the section it belongs to: the longest known prefix.
  const section = parentSection(pathname, Object.keys(pathToPage));
  const page =
    pathToPage[pathname] ??
    (section ? pathToPage[section] : undefined) ??
    (/^\/app\/admin\/users\/[^/]+$/.test(pathname) ? `${t("Admin.title")} / ${t("Admin.detail.title")}` : t("Dashboard.overview"));

  // Browser tab title follows the page.
  useEffect(() => {
    document.title = `${page} | ${t("Common.brand")}`;
  }, [page, t]);

  // Companies and invoices belong to one fiscal environment. A detail page for
  // an ID from the other environment would 404, so go back to its list.
  useEffect(() => {
    const onEnvironmentChange = () => {
      const path = window.location.pathname;
      if (/^\/app\/companies\/[^/]+$/.test(path)) router.replace("/app/companies");
      else if (/^\/app\/invoices\/(?!new$)[^/]+$/.test(path)) router.replace("/app/invoices");
      else if (/^\/app\/nfe\/(?!new$|number-gaps$)[^/]+$/.test(path)) router.replace("/app/nfe");
    };
    window.addEventListener("fiscal-environment-change", onEnvironmentChange);
    return () => window.removeEventListener("fiscal-environment-change", onEnvironmentChange);
  }, [router]);

  // The account was suspended by the platform team: every page shows why instead of failing.
  // Tied to the workspace it happened in, so switching to another one clears it.
  // Suspended for an unpaid plan, the billing page still opens so the plan can be paid, and the
  // answer only holds for the page that got it: after paying, the next page asks again.
  const [suspendedIn, setSuspendedIn] = useState<{ tenantId: string | null; kind: SuspensionKind; path: string } | null>(null);
  useEffect(() => onAccountSuspended((kind) => setSuspendedIn({ tenantId, kind, path: pathname })), [tenantId, pathname]);
  const suspension = suspendedIn !== null && suspendedIn.tenantId === tenantId && (suspendedIn.kind === "admin" || suspendedIn.path === pathname) ? suspendedIn.kind : null;
  const suspended = suspension === "admin" || (suspension === "nonpayment" && !/^\/app\/billing(\/|$)/.test(pathname));

  // Maintenance mode (Admin → Comunicação): the platform admin keeps working to turn it off.
  const [maintenance, setMaintenance] = useState<{ message: string | null } | null>(null);
  useEffect(() => onMaintenance((message) => setMaintenance({ message })), []);
  // The admin viewing an account as the customer still sees it during maintenance.
  const inMaintenance = maintenance !== null && !isPlatformAdmin && !impersonation;

  // Auth gate
  useEffect(() => {
    if (status === "anonymous") router.replace("/login");
  }, [status, router]);

  // Signed in without coming back to the invitation page (e.g. a social sign-in): finish accepting it.
  useEffect(() => {
    if (status === "authenticated" && shouldResumeInvite()) router.replace("/accept-invite");
  }, [status, router]);

  // Drawer: Escape closes, body scroll locks, focus moves in and back out.
  useEffect(() => {
    if (!sidebarOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenAt(null);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      opener?.focus?.();
    };
  }, [sidebarOpen]);

  if (status === "error") return <div className="flex min-h-dvh flex-col items-center justify-center gap-4"><p role="alert">{t("Session.unavailable")}</p><button className="btn btn-secondary" onClick={() => void refreshSession()}>{t("Session.retry")}</button></div>;
  if (isLoading || !isAuthenticated) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-bg text-[14px] text-text-3"
      >
        <RGNotasLogo size={22} variant="green" />
        <span>{t("Common.loading")}</span>
      </div>
    );
  }

  const permission = permissionForPath(pathname);
  return (
    <div key={tenantId} className="flex min-h-dvh flex-row bg-bg font-sans text-text">
      {/* Mobile scrim */}
      {sidebarOpen && (
        <div aria-hidden className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={closeSidebar} />
      )}

      <ProfileNamePrompt />

      <Sidebar activePath={pathname} open={sidebarOpen} onClose={closeSidebar} closeButtonRef={closeButtonRef} />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar page={page} menuOpen={sidebarOpen} onMenuToggle={() => setOpenAt(pathname)} />
        <main
          id="main"
          tabIndex={-1}
          className="relative flex-1 outline-none"
        >
          <div className="mx-auto w-full max-w-[1120px] px-4 py-6 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-8 lg:px-8 lg:py-10">
            {impersonation && session && <ImpersonationBanner impersonation={impersonation} authUserId={session.context.authUserId} />}
            <PlatformBanner onMaintenance={(message) => setMaintenance({ message })} />
            {(can("nfse.invoices.view") || can("nfe.documents.view")) && (
              <PortalStatusBanner environment={`${tenantId}:${fiscalEnvironment}`} nfse={can("nfse.invoices.view")} nfe={can("nfe.documents.view")} />
            )}
            {can("nfse.certificates.view") && <CertificateExpiryBanner environment={`${tenantId}:${fiscalEnvironment}`} />}
            {can("billing.view") && !impersonation && <PlanPaidBanner environment={`${tenantId}`} />}
            {can("nfse.invoices.view") && <TurnOfYearBanner environment={`${tenantId}:${fiscalEnvironment}`} />}
            <div key={`${tenantId}:${fiscalEnvironment}:${permission ?? "overview"}`}>{inMaintenance ? <MaintenanceScreen message={maintenance.message} onRetry={() => window.location.reload()} /> : suspended ? <AccountSuspended kind={suspension ?? "admin"} /> : canOpenPath(pathname, can) ? children : <NoAccess />}</div>
          </div>
        </main>
      </div>
    </div>
  );
}
