"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi } from "@/lib/api";
import type { Company, SavedCustomer } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

interface CustomerPortalModalProps {
  customer: SavedCustomer | null;
  onClose: () => void;
}

/**
 * The link of the customer's page: the notes the company issued to this CPF or CNPJ, with PDF and
 * XML, and what is still open. Anyone with the link sees the page, so "Trocar o link" closes the old one.
 */
export function CustomerPortalModal({ customer, onClose }: CustomerPortalModalProps) {
  const t = useTranslations("Customers.portal");
  const tc = useTranslations("Common");
  const apiError = useApiErrorText();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Mounted once per customer (keyed by the page), so the link and the messages start empty.
    if (!customer) return;
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(apiError(cause, t("failed"))); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer?.taxId]);

  async function make(renew: boolean) {
    if (!customer || !companyId) return;
    setBusy(true); setError(null); setCopied(false);
    try { setUrl((await companiesApi.customerPortalLink(companyId, customer.taxId, renew)).url); }
    catch (cause: unknown) { setError(apiError(cause, t("failed"))); }
    finally { setBusy(false); }
  }

  async function copy() {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
  }

  const whatsapp = url ? `https://wa.me/?text=${encodeURIComponent(t("whatsappText", { url }))}` : null;

  return (
    <Modal open={customer !== null} onClose={onClose} title={t("title", { name: customer?.name ?? "" })}>
      <div className="flex flex-col gap-4">
        <p className="text-[14px] text-text-2">{t("body")}</p>
        {companies.length > 1 && (
          <Field label={t("company")}>{(c) => <Select {...c} value={companyId} onChange={(event) => { setCompanyId(event.target.value); setUrl(null); }}>{companies.map((item) => <option key={item.id} value={item.id}>{item.tradeName || item.legalName}</option>)}</Select>}</Field>
        )}
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        {url ? (
          <>
            <Field label={t("link")}>{(c) => <Input {...c} readOnly value={url} onFocus={(event) => event.currentTarget.select()} />}</Field>
            <p className="text-[12.5px] text-text-3">{t("warning")}</p>
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="ghost" onClick={() => void make(true)} loading={busy}>{t("renew")}</Button>
              {whatsapp && <a className="btn btn-secondary" href={whatsapp} target="_blank" rel="noreferrer">{t("whatsapp")}</a>}
              <Button onClick={() => void copy()}>{copied ? t("copied") : t("copy")}</Button>
            </div>
          </>
        ) : (
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={onClose}>{tc("cancel")}</Button>
            <Button onClick={() => void make(false)} loading={busy} disabled={!companyId}>{t("make")}</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
