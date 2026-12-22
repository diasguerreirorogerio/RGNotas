"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { storeCredit } from "@/lib/api";
import { formatDate } from "@/lib/i18n-helpers";
import { formatBrl } from "@/lib/platform-admin";
import { DEFAULT_CREDIT_DAYS, parseReaisToCents, type StoreCreditDetail } from "@/lib/store-credit";
import type { SavedCustomer } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

interface StoreCreditModalProps {
  customer: SavedCustomer;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const numeric = (text: string) => text.replace(/[^\d.,]/g, "");
const day = (iso: string) => `${iso}T12:00:00`;

/** A customer's fiado: the limit, the days to pay and the sales still open. Mounted only while open. */
export function StoreCreditModal({ customer, canEdit, onClose, onSaved }: StoreCreditModalProps) {
  const t = useTranslations("Customers.credit");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [detail, setDetail] = useState<StoreCreditDetail | null | undefined>(undefined);
  const [limit, setLimit] = useState("");
  const [days, setDays] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    storeCredit.account(customer.taxId, controller.signal)
      .then((found) => {
        if (controller.signal.aborted) return;
        setDetail(found);
        if (found?.limitCents != null) setLimit((found.limitCents / 100).toFixed(2).replace(".", locale === "pt" ? "," : "."));
        if (found?.days != null) setDays(String(found.days));
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setDetail(null); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per customer
  }, [customer.taxId]);

  const limitCents = parseReaisToCents(limit);
  const daysValue = days.trim() === "" ? null : Number(days);
  const limitBad = limitCents !== null && Number.isNaN(limitCents);
  const daysBad = daysValue !== null && (!Number.isInteger(daysValue) || daysValue < 1 || daysValue > 365);
  const money = (cents: number) => formatBrl(cents, locale);

  async function save() {
    if (limitBad || daysBad) return;
    setSaving(true); setError(null);
    try {
      await storeCredit.setTerms(customer.taxId, { limitCents, days: daysValue });
      onSaved(limitCents === null ? t("turnedOff", { name: customer.name }) : t("saved", { name: customer.name, limit: money(limitCents) }));
    } catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  return (
    <Modal open onClose={onClose} title={t("title", { name: customer.name })}>
      <div className="flex flex-col gap-4 text-[14px] text-text-2">
        <p className="text-[13px] text-text-3">{t("intro")}</p>
        {detail && (
          <div className="grid grid-cols-3 gap-3" data-testid="credit-summary">
            <p><span className="block text-[12.5px] text-text-3">{t("openBalance")}</span><span className="tabular-nums text-text">{money(detail.openCents)}</span></p>
            <p><span className="block text-[12.5px] text-text-3">{t("overdue")}</span><span className={`tabular-nums ${detail.overdueCents > 0 ? "text-danger" : "text-text"}`}>{money(detail.overdueCents)}</span></p>
            <p><span className="block text-[12.5px] text-text-3">{t("available")}</span><span className="tabular-nums text-text">{detail.availableCents === null ? t("noLimit") : money(detail.availableCents)}</span></p>
          </div>
        )}
        {canEdit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("limit")} hint={t("limitHint")} error={limitBad ? t("invalid") : undefined}>
              {(c) => <Input {...c} inputMode="decimal" value={limit} onChange={(event) => setLimit(numeric(event.target.value))} />}
            </Field>
            <Field label={t("days")} hint={t("daysHint", { days: DEFAULT_CREDIT_DAYS })} error={daysBad ? t("daysInvalid") : undefined}>
              {(c) => <Input {...c} inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value.replace(/\D/g, ""))} />}
            </Field>
          </div>
        )}
        {detail && detail.debts.length > 0 && (
          <div>
            <p className="mb-1 text-text">{t("debts")}</p>
            <ul className="flex flex-col gap-1 text-[13px]" data-testid="credit-debts">
              {detail.debts.map((debt) => (
                <li key={debt.receivableId} className="flex justify-between gap-3">
                  <Link href={`/app/nfe/${encodeURIComponent(debt.documentId)}`} className="underline">{t(debt.documentType === "nfce" ? "debtNfce" : "debtNfe", { number: debt.documentNumber ?? "—" })}</Link>
                  <span className="tabular-nums">{money(debt.amountCents)} · {t("due", { date: formatDate(day(debt.dueDate), locale) })}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12.5px] text-text-4">{t("receiveHint")}</p>
          </div>
        )}
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{canEdit ? tc("cancel") : tc("close")}</Button>
          {canEdit && <Button onClick={() => void save()} loading={saving} disabled={limitBad || daysBad || detail === undefined}>{t("save")}</Button>}
        </div>
      </div>
    </Modal>
  );
}
