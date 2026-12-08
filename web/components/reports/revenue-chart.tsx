"use client";

import type { ReportNoteType, RevenueReport } from "@/lib/reports";

const TYPES: ReportNoteType[] = ["nfse", "nfe", "nfce"];
const COLOR: Record<ReportNoteType, string> = { nfse: "bg-accent", nfe: "bg-info", nfce: "bg-warn" };

interface RevenueChartProps {
  months: RevenueReport["byMonth"];
  title: string;
  typeLabel: (type: ReportNoteType) => string;
  monthLabel: (month: string, short?: boolean) => string;
  money: (cents: number) => string;
}

/** Revenue per month as stacked bars (NFS-e, NF-e, NFC-e), with a table for screen readers. */
export function RevenueChart({ months, title, typeLabel, monthLabel, money }: RevenueChartProps) {
  const max = Math.max(1, ...months.map((m) => m.amountCents));
  const shown = TYPES.filter((type) => months.some((m) => m.byType[type].amountCents > 0));
  return (
    <figure className="flex flex-col gap-3" data-testid="revenue-chart">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-medium text-text">{title}</span>
        <span aria-hidden className="flex flex-wrap gap-3 text-[12.5px] text-text-3">
          {shown.map((type) => (
            <span key={type} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${COLOR[type]}`} />{typeLabel(type)}</span>
          ))}
        </span>
      </figcaption>
      <div aria-hidden className="flex h-44 items-end gap-1.5">
        {months.map((m) => (
          <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${monthLabel(m.month)}: ${money(m.amountCents)}`}>
            <div className="flex flex-col-reverse overflow-hidden rounded-t-[4px]" style={{ height: `${(m.amountCents / max) * 100}%`, minHeight: m.amountCents > 0 ? 2 : 0 }}>
              {TYPES.map((type) => m.byType[type].amountCents > 0 && (
                <div key={type} className={COLOR[type]} style={{ height: `${(m.byType[type].amountCents / m.amountCents) * 100}%` }} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div aria-hidden className="flex gap-1.5">
        {months.map((m) => <span key={m.month} className="min-w-0 flex-1 truncate text-center text-[10.5px] text-text-4">{monthLabel(m.month, true)}</span>)}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>{months.map((m) => <tr key={m.month}><th scope="row">{monthLabel(m.month)}</th><td>{money(m.amountCents)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
