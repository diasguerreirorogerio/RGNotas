"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Circle, HelpCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { getProductionReadiness, type ProductionReadiness, type ProductionReadinessItem } from "@/lib/nfe";
import { useApiErrorText } from "@/lib/use-api-error";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

const ICON = { ok: CheckCircle2, pending: Circle, manual: HelpCircle } as const;
const TONE = { ok: "text-accent", pending: "text-text-4", manual: "text-warn" } as const;

/**
 * "Produção da NF-e e NFC-e": what is done and what is missing before the company can issue in
 * production. It reads only: production is turned on by the RG Notas team.
 */
export function ProductionReadinessCard({ companyId }: { companyId: string }) {
  const t = useTranslations("Nfe.production");
  const errorText = useApiErrorText();
  const [result, setResult] = useState<{ companyId: string; value?: ProductionReadiness; error?: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getProductionReadiness(companyId, controller.signal)
      .then((value) => setResult({ companyId, value }))
      .catch((cause: unknown) => { if (!controller.signal.aborted) setResult({ companyId, error: errorText(cause, t("loadFailed")) }); });
    return () => controller.abort();
  }, [companyId]); // eslint-disable-line react-hooks/exhaustive-deps -- load once per company

  const current = result?.companyId === companyId ? result : null;
  const detail = (item: ProductionReadinessItem): string | null => {
    if (item.id === "live_company_data" && item.details?.missing?.length) return t("missing", { fields: item.details.missing.join(", ") });
    if (item.id === "state_registration" && item.status !== "ok") return t("registrationHelp");
    if (item.id === "nfce_qr_code" && item.status === "manual") return t("qrManual", { uf: item.details?.uf ?? "" });
    if (item.id === "nfce_qr_code" && item.status === "pending") return t("qrUnavailable", { uf: item.details?.uf ?? "" });
    return null;
  };

  return (
    <Card className="flex flex-col gap-4 p-5" data-testid="production-readiness">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-medium">{t("title")}</h2>
        <p className="text-[13px] text-text-3">{t("subtitle")}</p>
      </div>
      {!current && <p className="text-sm text-text-3">{t("loading")}</p>}
      {current?.error && <p role="alert" className="text-sm text-danger">{current.error}</p>}
      {current?.value && (
        <>
          <div className="flex flex-wrap gap-2">
            <Badge variant={current.value.nfeReady ? "accent" : "gray"}>{t(current.value.nfeReady ? "nfeReady" : "nfeNotReady")}</Badge>
            <Badge variant={current.value.nfceReady ? "accent" : "gray"}>{t(current.value.nfceReady ? "nfceReady" : "nfceNotReady")}</Badge>
          </div>
          <ul className="flex flex-col gap-2.5">
            {current.value.items.map((item) => {
              const Icon = ICON[item.status];
              const extra = detail(item);
              return (
                <li key={item.id} className="flex items-start gap-2.5 text-[13.5px]" data-status={item.status}>
                  <Icon size={16} className={`mt-0.5 shrink-0 ${TONE[item.status]}`} aria-hidden />
                  <span className="flex flex-col">
                    <span>
                      {t(`items.${item.id}`)}
                      {item.model && <span className="text-text-3"> · {item.model === 65 ? "NFC-e" : "NF-e"}</span>}
                      {item.optional && <span className="text-text-3"> · {t("optional")}</span>}
                      <span className="sr-only"> ({t(`status.${item.status}`)})</span>
                    </span>
                    {extra && <span className="text-[12.5px] text-text-3">{extra}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-[12.5px] text-text-4">{t("footer")}</p>
        </>
      )}
    </Card>
  );
}
