"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { maskCurrency } from "@/lib/masks";
import { addDays, splitInstallments, toNumber, type NfeInstallmentForm } from "@/lib/nfe-form";

interface NfeInstallmentsFieldsProps {
  installments: NfeInstallmentForm[];
  onChange: (installments: NfeInstallmentForm[]) => void;
  /** Total of the note, to split it. */
  total: number;
  /** Today, YYYY-MM-DD (São Paulo): the first due date suggested is 30 days after it. */
  today: string;
  error: (field: string) => string | undefined;
}

const COUNTS = [2, 3, 4, 5, 6, 10, 12];

/** Sale in installments: the due dates and values that go in the invoice of the NF-e (`cobr`). */
export function NfeInstallmentsFields({ installments, onChange, total, today, error }: NfeInstallmentsFieldsProps) {
  const t = useTranslations("Nfe.form.installments");
  const locale = useLocale();
  const [count, setCount] = useState("3");
  const [first, setFirst] = useState(() => addDays(today, 30));
  const sum = installments.reduce((acc, row) => acc + Math.round(toNumber(row.amount || "0") * 100), 0) / 100;
  const money = (value: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "BRL" }).format(value);
  const set = (index: number, patch: Partial<NfeInstallmentForm>) => onChange(installments.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4" data-testid="nfe-installments">
      <h3 className="text-sm font-medium">{t("title")}</h3>
      <p className="text-[12.5px] text-text-3">{t("hint")}</p>
      {installments.length === 0 && (
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Field label={t("count")}>{(c) => <Select {...c} value={count} onChange={(e) => setCount(e.target.value)}>{COUNTS.map((n) => <option key={n} value={n}>{t("countOption", { count: n })}</option>)}</Select>}</Field>
          <Field label={t("first")}>{(c) => <Input {...c} type="date" min={today} value={first} onChange={(e) => setFirst(e.target.value)} />}</Field>
          <Button variant="secondary" disabled={!(total > 0) || !first} onClick={() => onChange(splitInstallments(total, Number(count), first))}>{t("split")}</Button>
        </div>
      )}
      {installments.map((row, index) => (
        <div key={index} className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Field label={t("dueDate", { number: String(index + 1).padStart(3, "0") })} error={error(`billing.installments[${index}].dueDate`)} required>{(c) => <Input {...c} type="date" min={today} value={row.dueDate} onChange={(e) => set(index, { dueDate: e.target.value })} />}</Field>
          <Field label={t("amount")} error={error(`billing.installments[${index}].amount`)} required>{(c) => <Input {...c} inputMode="decimal" placeholder="0,00" value={row.amount} onChange={(e) => set(index, { amount: maskCurrency(e.target.value) })} />}</Field>
          <Button variant="ghost" className="sm:mt-[26px]" onClick={() => onChange(installments.filter((_, i) => i !== index))} aria-label={t("remove", { number: index + 1 })}><Trash2 size={14} aria-hidden /></Button>
        </div>
      ))}
      {installments.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="secondary" onClick={() => onChange([...installments, { dueDate: addDays(installments[installments.length - 1].dueDate || today, 30), amount: "" }])}><Plus size={14} aria-hidden />{t("add")}</Button>
          <p className={`text-sm ${Math.round(sum * 100) > Math.round(total * 100) ? "text-warn" : "text-text-2"}`} role="status">{t("sum", { sum: money(sum), total: money(total) })}</p>
        </div>
      )}
      {error("billing.installments") && <p role="alert" className="text-[12.5px] text-danger">{error("billing.installments")}</p>}
    </div>
  );
}
