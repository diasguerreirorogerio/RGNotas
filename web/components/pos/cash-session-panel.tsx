"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDownCircle, ArrowUpCircle, Lock, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { cashDifference, cashSessions, type CashSessionDetail } from "@/lib/cash-sessions";
import { maskCurrency, parseCurrency } from "@/lib/masks";
import { useApiErrorText } from "@/lib/use-api-error";

type Action = "open" | "withdrawal" | "supply" | "close";

interface Props {
  companyId: string;
  /** Changes after each sale, so the expected cash follows it. */
  refreshKey: number;
  /** The open register of the person, or null. */
  onChange: (session: CashSessionDetail | null) => void;
}

/** Caixa por operador on the counter: open with a float, sangria, reforço and closing. */
export function CashSessionPanel({ companyId, refreshKey, onChange }: Props) {
  const t = useTranslations("Pos.cash");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const money = (value: number | string) => new Intl.NumberFormat(tag, { style: "currency", currency: "BRL" }).format(Number(value));
  const time = (iso: string) => new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  const loadKey = `${companyId}:${refreshKey}`;
  const [loaded, setLoaded] = useState<{ key: string; session: CashSessionDetail | null; failed: boolean } | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closedResult, setClosedResult] = useState<CashSessionDetail | null>(null);

  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    cashSessions
      .current(companyId, controller.signal)
      .then((session) => { setLoaded({ key: loadKey, session, failed: false }); onChange(session); })
      .catch(() => { if (!controller.signal.aborted) setLoaded({ key: loadKey, session: null, failed: true }); });
    return () => controller.abort();
    // onChange is a setter from the page: it does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, loadKey]);

  if (!companyId || loaded === null) return null;
  if (loaded.failed) return <p role="alert" className="banner banner-warn">{t("loadFailed")}</p>;
  const session = loaded.session;

  function start(next: Action) {
    setAction(next); setAmount(""); setNote(""); setError(null); setClosedResult(null);
  }

  function apply(next: CashSessionDetail | null) {
    setLoaded({ key: loadKey, session: next, failed: false });
    onChange(next);
  }

  const value = amount.trim() ? parseCurrency(amount) : null;
  const ready = action === "open" ? true : value !== null && (action === "close" || value > 0);

  async function confirm() {
    if (!action || !ready) return;
    setBusy(true); setError(null);
    try {
      if (action === "open") apply(await cashSessions.open(companyId, value ?? 0));
      else if (action === "close" && session) {
        const closed = await cashSessions.close(companyId, session.id, value ?? 0, note);
        setClosedResult(closed); apply(null);
      } else if (session && (action === "withdrawal" || action === "supply")) {
        await cashSessions.move(companyId, session.id, action, value ?? 0, note);
        apply(await cashSessions.detail(companyId, session.id));
      }
      setAction(null);
    } catch (cause) { setError(apiError(cause, t("failed"))); }
    finally { setBusy(false); }
  }

  const difference = session && action === "close" ? cashDifference(session.totals.expectedCash, value) : null;

  return (
    <>
      {closedResult && (
        <p role="status" className={`banner ${Number(closedResult.difference) === 0 ? "" : "banner-warn"}`}>
          {Number(closedResult.difference) === 0
            ? t("closedOk", { expected: money(closedResult.totals.expectedCash) })
            : t(Number(closedResult.difference) < 0 ? "closedShort" : "closedOver", { amount: money(Math.abs(Number(closedResult.difference))) })}
        </p>
      )}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4" data-testid="pos-cash">
        {session ? (
          <div className="flex flex-col gap-0.5">
            <p className="font-medium text-text">{t("openBy", { name: session.operatorName, time: time(session.openedAt) })}</p>
            <p className="text-[13px] text-text-2">{t("expected", { amount: money(session.totals.expectedCash) })}</p>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-text-2"><Lock size={16} aria-hidden /> {t("closed")}</div>
        )}
        <div className="flex flex-wrap gap-2">
          {session ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => start("withdrawal")}><ArrowUpCircle size={16} aria-hidden /> {t("withdrawal")}</Button>
              <Button variant="secondary" size="sm" onClick={() => start("supply")}><ArrowDownCircle size={16} aria-hidden /> {t("supply")}</Button>
              <Button size="sm" onClick={() => start("close")}>{t("close")}</Button>
            </>
          ) : (
            <Button size="sm" onClick={() => start("open")}><Wallet size={16} aria-hidden /> {t("open")}</Button>
          )}
        </div>
      </Card>

      <Modal open={action !== null} onClose={() => setAction(null)} title={action ? t(`${action}Title`) : ""}>
        <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
          {action === "close" && session && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
              <dt className="text-text-2">{t("float")}</dt><dd className="text-right">{money(session.totals.openingFloat)}</dd>
              <dt className="text-text-2">{t("salesCash")}</dt><dd className="text-right">{money(session.totals.salesCash)}</dd>
              <dt className="text-text-2">{t("supplies")}</dt><dd className="text-right">{money(session.totals.supplies)}</dd>
              <dt className="text-text-2">{t("withdrawals")}</dt><dd className="text-right">− {money(session.totals.withdrawals)}</dd>
              <dt className="font-medium text-text">{t("expectedLabel")}</dt><dd className="text-right font-medium">{money(session.totals.expectedCash)}</dd>
              <dt className="text-text-2">{t("sold", { count: session.sales.sold.count })}</dt><dd className="text-right">{money(session.sales.sold.total)}</dd>
            </dl>
          )}
          <Field label={t(action === "open" ? "floatLabel" : action === "close" ? "countedLabel" : "amountLabel")}>
            {(c) => <Input {...c} inputMode="numeric" autoFocus value={amount} placeholder={action === "open" ? "0,00" : ""} onChange={(event) => setAmount(maskCurrency(event.target.value))} />}
          </Field>
          {difference !== null && (
            <p role="status" className={difference === 0 ? "text-[13px] text-text-2" : "text-[13px] font-medium text-danger"}>
              {difference === 0 ? t("matches") : t(difference < 0 ? "short" : "over", { amount: money(Math.abs(difference)) })}
            </p>
          )}
          {action !== "open" && (
            <Field label={t("note")} optionalLabel={t("optional")}>
              {(c) => <Input {...c} value={note} maxLength={action === "close" ? 500 : 200} onChange={(event) => setNote(event.target.value)} />}
            </Field>
          )}
          {error && <p role="alert" className="banner banner-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAction(null)}>{t("cancel")}</Button>
            <Button type="submit" loading={busy} disabled={!ready}>{action ? t(`${action}Confirm`) : ""}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
