"use client";

import { useTranslations } from "next-intl";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { PRODUCT_ANNEXES, SERVICE_ANNEXES, type ProductAnnex, type RevenueReport, type ServiceAnnex } from "@/lib/reports";

interface TaxesPanelProps {
  report: RevenueReport;
  serviceAnnex: ServiceAnnex;
  productAnnex: ProductAnnex;
  onServiceAnnex: (annex: ServiceAnnex) => void;
  onProductAnnex: (annex: ProductAnnex) => void;
  money: (cents: number) => string;
  percent: (rate: number) => string;
  monthLabel: (month: string) => string;
}

function Amount({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-[13px] text-text-3">{label}</span>
      <span className="text-[20px] font-semibold tabular-nums text-text">{value}</span>
      {hint && <span className="text-[12.5px] text-text-4">{hint}</span>}
    </Card>
  );
}

/** Relatórios → Impostos: the taxes on the notes and, for one company in the Simples, the DAS estimate. */
export function TaxesPanel({ report, serviceAnnex, productAnnex, onServiceAnnex, onProductAnnex, money, percent, monthLabel }: TaxesPanelProps) {
  const t = useTranslations("Reports.taxes");
  const { nfse, products } = report.taxes;
  const simples = report.simples;
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="taxes-services" className="flex flex-col gap-3">
        <h2 id="taxes-services" className="text-[15px] font-semibold text-text">{t("services")}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Amount label={t("iss")} value={money(nfse.issCents)} />
          <Amount label={t("issWithheld")} value={money(nfse.issWithheldCents)} hint={t("issWithheldHint")} />
          <Amount label={t("federalWithheld")} value={money(nfse.federalWithheldCents)} hint={t("federalWithheldHint")} />
        </div>
        {nfse.notesWithoutCalculation > 0 && <p className="text-[13px] text-text-4">{t("withoutCalculation", { count: nfse.notesWithoutCalculation })}</p>}
      </section>
      <section aria-labelledby="taxes-products" className="flex flex-col gap-3">
        <h2 id="taxes-products" className="text-[15px] font-semibold text-text">{t("products")}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Amount label={t("approximateTaxes")} value={money(products.approximateTaxesCents)} hint={t("approximateTaxesHint")} />
          <Amount label={t("simplesCredit")} value={money(products.simplesCreditCents)} hint={t("simplesCreditHint")} />
        </div>
      </section>
      <section aria-labelledby="taxes-simples" className="flex flex-col gap-3" data-testid="simples-estimate">
        <h2 id="taxes-simples" className="text-[15px] font-semibold text-text">{t("simplesTitle")}</h2>
        {!simples.available ? (
          <p className="text-[13.5px] text-text-3">{t(`unavailable.${simples.reason}`)}</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={t("serviceAnnex")}>
                {(control) => (
                  <Select {...control} value={serviceAnnex} onChange={(event) => onServiceAnnex(event.target.value as ServiceAnnex)}>
                    {SERVICE_ANNEXES.map((annex) => <option key={annex} value={annex}>{t(`annex.${annex}`)}</option>)}
                  </Select>
                )}
              </Field>
              <Field label={t("productAnnex")}>
                {(control) => (
                  <Select {...control} value={productAnnex} onChange={(event) => onProductAnnex(event.target.value as ProductAnnex)}>
                    {PRODUCT_ANNEXES.map((annex) => <option key={annex} value={annex}>{t(`annex.${annex}`)}</option>)}
                  </Select>
                )}
              </Field>
              <Amount label={t("estimate")} value={money(simples.estimateCents)} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-[13.5px]">
                <caption className="sr-only">{t("simplesTitle")}</caption>
                <thead>
                  <tr className="border-b border-border text-left text-[12.5px] text-text-3">
                    <th scope="col" className="py-2 pr-3 font-medium">{t("col.month")}</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">{t("col.revenue")}</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">{t("col.rbt12")}</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">{t("col.rate")}</th>
                    <th scope="col" className="py-2 text-right font-medium">{t("col.estimate")}</th>
                  </tr>
                </thead>
                <tbody>
                  {simples.months.map((m) => (
                    <tr key={m.month} className="border-b border-border/60">
                      <th scope="row" className="py-2 pr-3 text-left font-normal capitalize text-text">{monthLabel(m.month)}</th>
                      <td className="py-2 pr-3 text-right tabular-nums">{money(m.serviceCents + m.productCents)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{money(m.rbt12UsedCents)}{m.monthsWithRevenue < 12 && <span className="ml-1 text-text-4" title={t("annualized")}>*</span>}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {[m.serviceCents > 0 ? `${t("short.service")} ${percent(m.serviceRate)}` : null, m.productCents > 0 ? `${t("short.product")} ${percent(m.productRate)}` : null].filter(Boolean).join(" · ") || "—"}
                      </td>
                      <td className="py-2 text-right font-medium tabular-nums text-text">{money(m.estimateCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {simples.months.some((m) => m.monthsWithRevenue < 12) && <p className="text-[12.5px] text-text-4">* {t("annualized")}</p>}
            {simples.aboveCeiling && <p role="status" className="banner banner-danger">{t("aboveCeiling")}</p>}
            <p className="text-[12.5px] text-text-4">{t("disclaimer")}</p>
          </>
        )}
      </section>
    </div>
  );
}
