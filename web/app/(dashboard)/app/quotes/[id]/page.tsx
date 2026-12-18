"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, FileText, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { companies as companiesApi, quotes as api, type Quote } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/i18n-helpers";
import { quoteInvoiceHref } from "@/lib/invoice-copy";
import { maskTaxId } from "@/lib/masks";
import { formatBrl } from "@/lib/platform-admin";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const day = (iso: string) => `${iso}T12:00:00`;

/** One quote as a sheet to print or save as PDF for the customer (only `.print-sheet` prints: see globals.css). */
export default function QuoteSheetPage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations("Quotes");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { can } = useAuth();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.get(id)
      .then(async (value) => {
        if (!active) return;
        setQuote(value);
        // The sheet still prints without the provider block if the company cannot be read.
        const owner = await companiesApi.get(value.companyId).catch(() => null);
        if (active) setCompany(owner);
      })
      .catch((cause: unknown) => { if (active) setError(apiError(cause, t("sheet.notFound"))); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const back = <Link href="/app/quotes" className="btn btn-ghost w-fit print:hidden"><ArrowLeft size={15} aria-hidden /> {t("sheet.back")}</Link>;
  if (error) return <div className="flex flex-col gap-4">{back}<p role="alert" className="banner banner-danger">{error}</p></div>;
  if (!quote) return <div className="flex flex-col gap-4">{back}<p className="text-text-3">{tc("loading")}</p></div>;

  const { customer, service } = quote;
  const address = company && [company.address.street && `${company.address.street}, ${company.address.number ?? ""}`.trim(), company.address.district, company.address.city && `${company.address.city}/${company.address.state ?? ""}`].filter(Boolean).join(" · ");
  const customerPlace = [customer.city, customer.state].filter(Boolean).join("/");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        {back}
        <span className="flex flex-wrap gap-2">
          {can("nfse.invoices.issue") && quote.status !== "invoiced" && quote.status !== "declined" && (
            <Link href={quoteInvoiceHref(quote.id)} className="btn btn-secondary"><FileText size={15} aria-hidden /> {t("issue")}</Link>
          )}
          {quote.status === "invoiced" && quote.invoiceId && (
            <Link href={`/app/invoices/${encodeURIComponent(quote.invoiceId)}`} className="btn btn-secondary"><FileText size={15} aria-hidden /> {t("viewInvoice")}</Link>
          )}
          <Button variant="accent" onClick={() => window.print()}><Printer size={15} aria-hidden /> {t("print")}</Button>
        </span>
      </div>
      <p className="text-[12.5px] text-text-4 print:hidden">{t("sheet.printHint")}</p>

      <article className="print-sheet mx-auto flex w-full max-w-[780px] flex-col gap-6 rounded-lg bg-white p-8 text-[14px] leading-relaxed text-neutral-900 shadow-sm">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-200 pb-4">
          <div>
            <h1 className="text-[22px] font-semibold">{t("sheet.title", { number: quote.number })}</h1>
            <p className="text-neutral-600">{t("sheet.issuedOn", { date: formatDate(quote.createdAt, locale) })}</p>
            {quote.validUntil && <p className="text-neutral-600">{t("sheet.validUntil", { date: formatDate(day(quote.validUntil), locale) })}</p>}
          </div>
          {company && (
            <div className="text-right">
              <p className="text-[12px] uppercase tracking-wide text-neutral-500">{t("sheet.provider")}</p>
              <p className="font-semibold">{company.tradeName || company.legalName}</p>
              {company.tradeName && <p>{company.legalName}</p>}
              <p>{t("sheet.taxId", { value: maskTaxId(company.taxId) })}</p>
              {address && <p className="text-neutral-600">{address}</p>}
            </div>
          )}
        </header>
        <section>
          <h2 className="text-[12px] uppercase tracking-wide text-neutral-500">{t("sheet.customer")}</h2>
          <p className="font-semibold">{customer.name}</p>
          {customer.taxId && <p>{t("sheet.taxId", { value: maskTaxId(customer.taxId) })}</p>}
          {customer.email && <p>{customer.email}</p>}
          {customerPlace && <p className="text-neutral-600">{customerPlace}</p>}
        </section>
        <section>
          <h2 className="text-[12px] uppercase tracking-wide text-neutral-500">{t("sheet.service")}</h2>
          <p className="whitespace-pre-line">{service.description}</p>
          <p className="text-[12.5px] text-neutral-500">{t("sheet.serviceCode", { code: service.code })}</p>
        </section>
        <section className="flex items-baseline justify-between border-y border-neutral-200 py-3">
          <span className="font-medium">{t("sheet.total")}</span>
          <span className="text-[20px] font-semibold tabular-nums">{formatBrl(quote.amountCents, locale)}</span>
        </section>
        {quote.notes && (
          <section>
            <h2 className="text-[12px] uppercase tracking-wide text-neutral-500">{t("sheet.notes")}</h2>
            <p className="whitespace-pre-line">{quote.notes}</p>
          </section>
        )}
      </article>
    </div>
  );
}
