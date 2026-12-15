"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { billing } from "@/lib/api";

/**
 * Admin → Cobrança: warns when the checkout offers no way to pay at all (no Pix, no static Pix key,
 * no card), so customers cannot buy a plan or extra invoices. Reads the same list the checkout uses,
 * again whenever the settings change. Silent while loading or when the list cannot be read.
 */
export function NoPaymentMethodBanner({ refreshKey }: { refreshKey: unknown }) {
  const t = useTranslations("PaymentSettings");
  const [none, setNone] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    const load = async () => {
      try {
        const m = (await billing.plan(abort.signal)).paymentMethods;
        if (!abort.signal.aborted) setNone(!m.pix && !m.card && !m.pix_key);
      } catch {
        /* Unknown is not "none". */
      }
    };
    void load();
    return () => abort.abort();
  }, [refreshKey]);

  if (!none) return null;
  return (
    <p role="alert" data-testid="no-payment-method" className="banner banner-danger">
      <span><strong className="font-medium">{t("noMethodTitle")}</strong> {t("noMethodBody")}</span>
    </p>
  );
}
