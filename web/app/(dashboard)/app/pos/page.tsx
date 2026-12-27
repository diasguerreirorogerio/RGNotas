"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { MessageCircle, Minus, Plus, Printer, ScanBarcode, ShoppingCart, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CustomerPicker } from "@/components/invoices/customer-picker";
import { CashSessionPanel } from "@/components/pos/cash-session-panel";
import { ShareWhatsAppDialog } from "@/components/invoices/share-whatsapp-dialog";
import { Card } from "@/components/ui/card";
import { DetailSkeleton } from "@/components/ui/detail-skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { BarcodeScanButton, BarcodeScanner } from "@/components/ui/barcode-scanner";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, loyalty as loyaltyApi, priceRules as priceRulesApi, salespeople as salespeopleApi, storeCredit, type Salesperson } from "@/lib/api";
import { cashbackFor, usableCashback, type LoyaltyCustomer } from "@/lib/loyalty";
import { applyPriceRules, todayInSaoPaulo, type PriceRule } from "@/lib/price-rules";
import { cashSessions, type CashSessionDetail } from "@/lib/cash-sessions";
import { useAuth } from "@/lib/auth";
import { maskCurrency, maskTaxId, parseCurrency } from "@/lib/masks";
import { createNfce, getNfe, nfeFile, type NfeDocument, type NfeStatus } from "@/lib/nfe";
import { printPdf, readAutoPrint, saveAutoPrint, subscribeAutoPrint } from "@/lib/print";
import { emptyPosTerminal, posCard, readPosTerminal, savePosTerminal, subscribePosTerminal } from "@/lib/pos-terminal";
import { CARD_BRANDS } from "@/lib/nfce-form";
import { useProducts } from "@/lib/nfe-products";
import { isConnectionError, posCacheKey, readCart, readOnline, readPendingKey, readSnapshot, saveCart, savePendingKey, saveSnapshot, subscribeOnline } from "@/lib/pos-offline";
import { creditState, STORE_CREDIT, type StoreCreditAccount } from "@/lib/store-credit";
import { addToCart, CASH, cartTotal, changeFor, exactProduct, lineAmount, parseEntry, POS_MEANS, searchProducts, setQuantity, toSaleInput, type CartLine, type PosMeans } from "@/lib/pos";
import { formatQuantity, isLowStock } from "@/lib/stock";
import type { Company, ProductFavorite } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** The company used last on this browser, so the counter opens ready. */
const COMPANY_KEY = "rgnotas.pos.company";
const SELLER_KEY = "rgnotas.pos.seller";
/** States after which the note no longer changes by itself. */
const SETTLED: NfeStatus[] = ["authorized", "rejected", "denied", "manual_review", "contingency_pending", "cancelled", "discarded"];
const POLL_MS = 2000;
const POLL_TRIES = 15;

/** The salesperson last chosen at this computer for the company. */
function readSeller(companyId: string): string {
  try { return localStorage.getItem(`${SELLER_KEY}:${companyId}`) ?? ""; } catch { return ""; }
}

function readCompany(): string {
  try { return localStorage.getItem(COMPANY_KEY) ?? ""; } catch { return ""; }
}

/** The counter: find products (typed or scanned), add them to the sale, take the payment and issue the NFC-e. */
const EMPTY_TERMINAL = emptyPosTerminal();
const emptyTerminalSnapshot = () => EMPTY_TERMINAL;

export default function PosPage() {
  const t = useTranslations("Pos");
  const tPay = useTranslations("Nfe.form.paymentMeans");
  const tCard = useTranslations("Nfe.consumer");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { fiscalEnvironment, features } = useAuth();
  const productionLocked = fiscalEnvironment === "live" && !features.nfeProduction;
  const money = (value: number) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { style: "currency", currency: "BRL" }).format(value);

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const { products, loaded, cachedAt } = useProducts(companyId, { offlineCache: true });
  const online = useSyncExternalStore(subscribeOnline, readOnline, () => true);
  const [entry, setEntry] = useState("");
  const [active, setActive] = useState(0);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [rules, setRules] = useState<ReadonlyMap<string, PriceRule>>(new Map());
  const [means, setMeans] = useState<PosMeans>(CASH);
  const [received, setReceived] = useState("");
  const [cardAuth, setCardAuth] = useState("");
  const [cardBrand, setCardBrand] = useState("");
  const terminal = useSyncExternalStore(subscribePosTerminal, readPosTerminal, emptyTerminalSnapshot);
  const [taxId, setTaxId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [email, setEmail] = useState("");
  /** Fiado: the customer's credit (undefined while it loads, null when the customer was never saved). */
  const [credit, setCredit] = useState<{ taxId: string; account: StoreCreditAccount | null } | null>(null);
  /** Cashback: the customer's balance (null when it could not be read) and whether this sale uses it. */
  const [loyalty, setLoyalty] = useState<{ taxId: string; customer: LoyaltyCustomer | null } | null>(null);
  const [useCashback, setUseCashback] = useState(false);
  const [loyaltyRefresh, setLoyaltyRefresh] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<NfeDocument | null>(null);
  const [printing, setPrinting] = useState(false);
  const autoPrint = useSyncExternalStore(subscribeAutoPrint, readAutoPrint, () => false);
  const printedFor = useRef<string | null>(null);
  const [whatsAppOpen, setWhatsAppOpen] = useState(false);
  const [cashSession, setCashSession] = useState<CashSessionDetail | null>(null);
  const [cashRefresh, setCashRefresh] = useState(0);
  const [sellers, setSellers] = useState<Salesperson[]>([]);
  const [sellerId, setSellerId] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const key = useRef<{ body: string; value: string } | null>(null);
  const inFlight = useRef(false);

  function openCompanies(list: Company[]) {
    setCompanies(list);
    const saved = readCompany();
    const id = list.some((c) => c.id === saved) ? saved : list[0]?.id ?? "";
    setCompanyId(id);
    // The cart left open on this computer comes back (a reload or a drop of the internet does not lose it).
    if (id) { setCart(readCart(id)); key.current = readPendingKey(id); }
  }

  useEffect(() => {
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => {
        saveSnapshot(posCacheKey.companies(fiscalEnvironment), list);
        openCompanies(list);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        // Without internet, the companies kept in this browser let the sale go on.
        const cached = isConnectionError(cause) ? readSnapshot<Company[]>(posCacheKey.companies(fiscalEnvironment)) : null;
        if (cached && Array.isArray(cached.data) && cached.data.length > 0) { openCompanies(cached.data); return; }
        setCompanies([]); setError(apiError(cause, t("loadFailed")));
      });
    return () => controller.abort();
    // The companies belong to the environment in use: reload when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment]);

  // Keeps the open cart in this browser while it changes.
  useEffect(() => { if (companyId) saveCart(companyId, cart); }, [companyId, cart]);

  // Follows the note until the SEFAZ answers, so the receipt can be printed right away.
  useEffect(() => {
    if (!issued || SETTLED.includes(issued.status)) return;
    const controller = new AbortController();
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > POLL_TRIES) { clearInterval(timer); return; }
      getNfe(issued.id, controller.signal).then((doc) => { if (!controller.signal.aborted) setIssued(doc); }).catch(() => undefined);
    }, POLL_MS);
    return () => { clearInterval(timer); controller.abort(); };
  }, [issued]);

  // Atacado and promotion prices of the company's products; without them the list price applies.
  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    priceRulesApi.list(companyId, controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setRules(new Map(list.map((rule) => [rule.productId, rule])));
        saveSnapshot(posCacheKey.rules(companyId), list);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        const cached = isConnectionError(cause) ? readSnapshot<PriceRule[]>(posCacheKey.rules(companyId)) : null;
        setRules(new Map((cached && Array.isArray(cached.data) ? cached.data : []).map((rule) => [rule.productId, rule])));
      });
    return () => controller.abort();
  }, [companyId]);

  // The salespeople of the company; the last one chosen on this computer stays selected.
  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    salespeopleApi.list(companyId, controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        const active = list.filter((person) => person.active);
        setSellers(active);
        const saved = readSeller(companyId);
        setSellerId(active.some((person) => person.id === saved) ? saved : "");
      })
      .catch(() => { if (!controller.signal.aborted) { setSellers([]); setSellerId(""); } });
    return () => controller.abort();
  }, [companyId]);

  function chooseSeller(id: string) {
    setSellerId(id);
    try { localStorage.setItem(`${SELLER_KEY}:${companyId}`, id); } catch { /* blocked storage: chosen again next time */ }
  }

  // Fiado needs the customer's limit: read it again whenever the customer changes.
  const creditKey = means === STORE_CREDIT ? taxId.replace(/\D/g, "") : "";
  useEffect(() => {
    if (creditKey.length !== 11 && creditKey.length !== 14) return;
    const controller = new AbortController();
    storeCredit.account(creditKey, controller.signal)
      .then((account) => { if (!controller.signal.aborted) setCredit({ taxId: creditKey, account }); })
      .catch(() => { if (!controller.signal.aborted) setCredit({ taxId: creditKey, account: null }); });
    return () => controller.abort();
  }, [creditKey]);

  // Cashback: the balance of the identified customer, read again whenever the customer changes.
  const loyaltyKey = taxId.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  const loyaltyFor = companyId && (loyaltyKey.length === 11 || loyaltyKey.length === 14) ? loyaltyKey : "";
  useEffect(() => {
    if (!loyaltyFor) return;
    const controller = new AbortController();
    loyaltyApi.customer(companyId, loyaltyFor, controller.signal)
      .then((customer) => { if (!controller.signal.aborted) setLoyalty({ taxId: loyaltyFor, customer }); })
      .catch(() => { if (!controller.signal.aborted) setLoyalty({ taxId: loyaltyFor, customer: null }); });
    return () => controller.abort();
  }, [companyId, loyaltyFor, loyaltyRefresh]);

  // The cart as it is sold: each line at the price its atacado or promotion gives today.
  const priced = applyPriceRules(cart, rules, todayInSaoPaulo());
  const grossCents = Math.round(cartTotal(priced) * 100);
  const loyaltyCustomer = loyalty && loyalty.taxId === loyaltyFor ? loyalty.customer : null;
  const loyaltyOn = loyaltyCustomer?.program.active === true;
  const cashbackCents = loyaltyOn && useCashback ? usableCashback(loyaltyCustomer.balanceCents, grossCents) : 0;
  const total = (grossCents - cashbackCents) / 100;
  const receivedValue = received.trim() ? parseCurrency(received) : 0;
  const shortCash = means === CASH && received.trim() !== "" && receivedValue < total;
  const creditFor = creditKey.length === 11 || creditKey.length === 14 ? creditKey : "";
  const credits = means === STORE_CREDIT ? creditState(creditFor, credit && credit.taxId === creditFor ? credit.account : undefined, Math.round(total * 100)) : null;
  const creditBlocked = credits !== null && credits.kind !== "ok";
  const results = searchProducts(products, parseEntry(entry).term);
  const company = companies?.find((c) => c.id === companyId);

  function chooseCompany(id: string) {
    setCompanyId(id); setCart(readCart(id)); key.current = readPendingKey(id); setIssued(null); setError(null); setCashSession(null);
    try { localStorage.setItem(COMPANY_KEY, id); } catch { /* blocked storage: chosen again next time */ }
  }

  function add(product: ProductFavorite, quantity: number) {
    setCart((current) => addToCart(current, product, quantity));
    setEntry(""); setActive(0); setNotFound(null); setIssued(null);
    search.current?.focus();
  }

  function submitEntry() {
    const { quantity, term } = parseEntry(entry);
    if (!term) return;
    const product = exactProduct(products, term) ?? results[active] ?? (results.length === 1 ? results[0] : undefined);
    if (product) add(product, quantity);
    else setNotFound(term);
  }

  /** A code read by the camera: like a scanner, one unit of the product with that GTIN or code. */
  function scanned(code: string) {
    const product = exactProduct(products, code);
    if (product) { add(product, 1); setScanStatus(t("scan.added", { name: product.description })); }
    else { setScanStatus(t("search.notFound", { term: code })); }
  }

  function newSale() {
    setUseCashback(false); setNotice(null); savePendingKey(companyId, null);
    setCart([]); setReceived(""); setCardAuth(""); setCardBrand(""); setTaxId(""); setCustomerName(""); setEmail(""); setMeans(CASH); setError(null); setIssued(null); key.current = null;
    search.current?.focus();
  }

  async function issue() {
    if (inFlight.current || cart.length === 0 || shortCash || creditBlocked || productionLocked || !online) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const input = toSaleInput({ companyId, cart: priced, means, received: receivedValue, taxId, email, name: customerName, card: posCard(terminal, { auth: cardAuth, brand: means === "17" ? "" : cardBrand }), discountCents: cashbackCents });
      const body = JSON.stringify(input);
      if (key.current?.body !== body) key.current = { body, value: crypto.randomUUID() };
      const accepted = await createNfce(input, key.current.value);
      savePendingKey(companyId, null);
      // The sale never depends on the register: a failure here only leaves the note out of it.
      if (cashSession) await cashSessions.attach(companyId, cashSession.id, accepted.id).catch(() => undefined);
      if (sellerId) await salespeopleApi.linkSale(companyId, sellerId, accepted.id).catch(() => undefined);
      // Cashback: takes what was used off the balance, then credits what this sale earns. A note the SEFAZ
      // refuses stops counting by itself, so the balance comes back.
      setNotice(null);
      if (loyaltyOn) {
        if (cashbackCents > 0) await loyaltyApi.redeem(companyId, accepted.id, cashbackCents).catch(() => setNotice(t("loyalty.redeemFailed")));
        const earned = await loyaltyApi.earn(companyId, accepted.id).catch(() => null);
        if (earned && earned.earnedCents > 0) setNotice((current) => current ?? t("loyalty.earned", { amount: money(earned.earnedCents / 100) }));
      }
      setUseCashback(false); setLoyaltyRefresh((n) => n + 1);
      setCashRefresh((n) => n + 1);
      const doc = await getNfe(accepted.id).catch(() => null);
      setIssued(doc ?? ({ id: accepted.id, status: accepted.status, documentsReady: false } as NfeDocument));
      setCart([]); setReceived(""); setCardAuth(""); setCardBrand(""); setTaxId(""); setEmail(""); setMeans(CASH); setCredit(null); key.current = null;
      search.current?.focus();
    } catch (cause) {
      // No connection: the sale stays on the screen with the same key, so sending it again never issues twice.
      if (isConnectionError(cause)) { savePendingKey(companyId, key.current); setError(t("offline.issueFailed")); }
      else setError(apiError(cause, t("issueFailed")));
    }
    finally { inFlight.current = false; setBusy(false); }
  }

  /** The 80 mm receipt straight to the printer; where the browser cannot print from the page, it opens in a new tab. */
  async function printReceipt(id = issued?.id) {
    if (!id) return;
    printedFor.current = id;
    setPrinting(true);
    try {
      const blob = await nfeFile(id, "pdf", "80mm");
      try { await printPdf(blob); }
      catch {
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank", "noopener");
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (cause) { setError(apiError(cause, t("printFailed"))); }
    finally { setPrinting(false); }
  }

  // With "print as soon as it is authorized" on, each authorized sale prints once by itself.
  useEffect(() => {
    if (!autoPrint || !issued || issued.status !== "authorized" || !issued.documentsReady || printedFor.current === issued.id) return;
    void printReceipt(issued.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrint, issued]);

  // F2 issues the sale wherever the focus is.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "F2") { event.preventDefault(); void issue(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (companies === null) return <div className="flex flex-col gap-6"><PageHeader title={t("title")} subtitle={t("subtitle")} /><DetailSkeleton label={tc("loading")} /></div>;

  if (companies.length === 0)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} subtitle={t("subtitle")} />
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        <EmptyState icon={ShoppingCart} title={t("noCompany.title")} description={t("noCompany.body")} action={<Link href="/app/companies" className="btn">{t("noCompany.action")}</Link>} />
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={<div className="flex flex-wrap gap-2"><Link href="/app/pos/registers" className="btn btn-secondary">{t("registers")}</Link><Link href="/app/pos/closing" className="btn btn-secondary">{t("closing")}</Link><Link href="/app/pos/salespeople" className="btn btn-secondary">{t("salespeople")}</Link><Link href="/app/pos/loyalty" className="btn btn-secondary">{t("loyaltyLink")}</Link></div>} />
      {!online && <p role="status" className="banner banner-warn" data-testid="pos-offline">{t("offline.banner")}</p>}
      {cachedAt && <p className="text-[12.5px] text-text-3" data-testid="pos-cached">{t("offline.cached", { when: new Date(cachedAt).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) })}</p>}
      {fiscalEnvironment === "test" && <p role="note" className="banner">{t("homologation")}</p>}
      {productionLocked && <p role="note" className="banner banner-warn">{t("productionLocked")}</p>}

      {companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => chooseCompany(event.target.value)}>
              {companies.map((item) => <option key={item.id} value={item.id}>{item.tradeName || item.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      <CashSessionPanel companyId={companyId} refreshKey={cashRefresh} onChange={setCashSession} />

      {sellers.length > 0 && (
        <Field label={t("seller")} hint={t("sellerHint")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={sellerId} onChange={(event) => chooseSeller(event.target.value)}>
              <option value="">{t("noSeller")}</option>
              {sellers.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </Select>
          )}
        </Field>
      )}

      {issued && (
        <Card className="flex flex-col gap-3 p-5" data-testid="pos-issued">
          <p role="status" className="font-medium text-text">{t(`issued.${statusGroup(issued.status)}`, { number: issued.number ?? "" })}</p>
          {issued.status === "rejected" || issued.status === "denied" ? <p className="text-[13px] text-text-2">{issued.xMotivo ?? ""}</p> : null}
          {notice && <p className="text-[13px] text-text-2" data-testid="pos-loyalty-notice">{notice}</p>}
          <div className="flex flex-wrap gap-2.5">
            {issued.documentsReady && <Button onClick={() => void printReceipt()} loading={printing}><Printer size={16} aria-hidden /> {t("print")}</Button>}
            {issued.documentsReady && issued.status === "authorized" && <Button variant="secondary" onClick={() => setWhatsAppOpen(true)}><MessageCircle size={16} aria-hidden /> {t("whatsApp")}</Button>}
            <Link href={`/app/nfe/${issued.id}`} className="btn btn-secondary">{t("open")}</Link>
            <Button variant="ghost" onClick={newSale}>{t("newSale")}</Button>
          </div>
        </Card>
      )}
      {issued && whatsAppOpen && <ShareWhatsAppDialog invoiceId={issued.id} noteLabel={`NFC-e${issued.number ? ` ${issued.number}` : ""}`} customerName={issued.recipient?.name} open onClose={() => setWhatsAppOpen(false)} />}

      {error && <p role="alert" className="banner banner-danger">{error}</p>}

      {loaded && products.length === 0 ? (
        <EmptyState icon={ScanBarcode} title={t("noProducts.title")} description={t("noProducts.body")} action={<Link href="/app/products" className="btn">{t("noProducts.action")}</Link>} />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-4">
            <Card className="relative flex flex-col gap-2 p-5">
              <label htmlFor="pos-search" className="text-[13px] font-medium text-text-2">{t("search.label")}</label>
              <div className="flex gap-2">
              <input
                id="pos-search" ref={search} autoFocus type="search" className="field text-[16px]" autoComplete="off" spellCheck={false}
                placeholder={t("search.placeholder")} value={entry}
                role="combobox" aria-expanded={results.length > 0} aria-controls="pos-results" aria-autocomplete="list"
                onChange={(event) => { setEntry(event.target.value); setActive(0); setNotFound(null); }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") { event.preventDefault(); submitEntry(); }
                  else if (event.key === "ArrowDown") { event.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)); }
                  else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
                  else if (event.key === "Escape") { setEntry(""); setNotFound(null); }
                }}
              />
              <BarcodeScanButton onClick={() => { setScanStatus(null); setScanning(true); }} />
              </div>
              <p className="text-[12.5px] text-text-3">{t("search.hint")}</p>
              {notFound && <p role="alert" className="text-[13px] text-warn">{t("search.notFound", { term: notFound })}</p>}
              {results.length > 0 && (
                <ul id="pos-results" role="listbox" aria-label={t("search.results")} className="flex flex-col rounded-md border border-border">
                  {results.map((product, index) => (
                    <li key={product.id} role="option" aria-selected={index === active}>
                      <button type="button" className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[14px] ${index === active ? "bg-surface-alt" : ""}`} onMouseDown={(event) => event.preventDefault()} onClick={() => add(product, parseEntry(entry).quantity)}>
                        <span className="min-w-0 truncate">{product.description}{product.code ? <span className="ml-2 font-mono text-[12px] text-text-3">{product.code}</span> : null}{product.stockQuantity != null ? <span className={`ml-2 text-[12px] ${isLowStock(product) ? "text-warn" : "text-text-3"}`}>{t("stockLeft", { quantity: formatQuantity(product.stockQuantity, locale) })}</span> : null}</span>
                        <span className="tabular-nums text-text-2">{money(product.unitPrice)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="flex flex-col gap-3 p-5">
              <h2 className="font-medium">{t("cart.title")}</h2>
              {cart.length === 0 ? <p className="text-[14px] text-text-3">{t("cart.empty")}</p> : (
                <ul className="flex flex-col divide-y divide-border" aria-label={t("cart.title")}>
                  {priced.map((line) => (
                    <li key={line.productId} className="flex flex-wrap items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium text-text">{line.description}</p>
                        <p className="text-[12.5px] tabular-nums text-text-3">{money(line.unitPrice)} / {line.unit}{line.priceKind !== "list" && <> <s className="ml-1">{money(line.listPrice)}</s> <Badge variant="accent" className="ml-1">{t(`priceKind.${line.priceKind}`)}</Badge></>}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="sm" aria-label={t("cart.less", { name: line.description })} onClick={() => setCart((c) => setQuantity(c, line.productId, line.quantity - 1))}><Minus size={14} aria-hidden /></Button>
                        <input
                          className="field w-[72px] text-center tabular-nums" inputMode="decimal" aria-label={t("cart.quantity", { name: line.description })}
                          value={String(line.quantity).replace(".", locale === "pt" ? "," : ".")}
                          onChange={(event) => { const value = Number(event.target.value.replace(",", ".")); if (Number.isFinite(value) && value > 0) setCart((c) => setQuantity(c, line.productId, value)); }}
                        />
                        <Button variant="ghost" size="sm" aria-label={t("cart.more", { name: line.description })} onClick={() => setCart((c) => setQuantity(c, line.productId, line.quantity + 1))}><Plus size={14} aria-hidden /></Button>
                      </div>
                      <span className="w-[96px] text-right text-[14px] tabular-nums text-text">{money(lineAmount(line))}</span>
                      <Button variant="ghost" size="sm" aria-label={t("cart.remove", { name: line.description })} onClick={() => setCart((c) => setQuantity(c, line.productId, 0))}><Trash2 size={14} aria-hidden /></Button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="flex flex-col gap-4 p-5 lg:sticky lg:top-6">
            <div>
              <p className="text-[13px] text-text-3">{t("total")}</p>
              <p className="text-[32px] font-semibold tabular-nums text-text" data-testid="pos-total">{money(total)}</p>
              {company && <p className="text-[12.5px] text-text-3">{company.tradeName || company.legalName}</p>}
            </div>
            <div role="radiogroup" aria-label={t("means")} className="grid grid-cols-2 gap-2">
              {POS_MEANS.map((value) => (
                <button key={value} type="button" role="radio" aria-checked={means === value} onClick={() => setMeans(value)} className={`rounded-[10px] border px-3 py-2 text-[14px] ${means === value ? "border-accent text-text" : "border-border text-text-3"}`}>{tPay(value)}</button>
              ))}
            </div>
            {means === CASH && (
              <>
                <Field label={t("received")} hint={t("receivedHint")} error={shortCash ? t("receivedShort") : undefined} optionalLabel={t("optional")}>
                  {(c) => <Input {...c} inputMode="decimal" placeholder="0,00" value={received} onChange={(event) => setReceived(maskCurrency(event.target.value))} />}
                </Field>
                {receivedValue > total && <p className="text-[15px] text-text" data-testid="pos-change">{t("change", { amount: money(changeFor(total, receivedValue)) })}</p>}
              </>
            )}
            {means !== CASH && (
              <div className="grid gap-3" data-testid="pos-card">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={tCard("cardAuth")} hint={t("cardAuthHint")} optionalLabel={t("optional")}>
                    {(c) => <Input {...c} autoComplete="off" maxLength={128} placeholder={tCard("cardAuthPlaceholder")} value={cardAuth} onChange={(event) => setCardAuth(event.target.value)} />}
                  </Field>
                  {means !== "17" && (
                    <Field label={tCard("cardBrand")} optionalLabel={t("optional")}>
                      {(c) => (
                        <Select {...c} value={cardBrand} onChange={(event) => setCardBrand(event.target.value)}>
                          <option value="">{tCard("cardBrandNone")}</option>
                          {CARD_BRANDS.map((brand) => <option key={brand} value={brand}>{tCard(`brands.${brand}`)}</option>)}
                        </Select>
                      )}
                    </Field>
                  )}
                </div>
                <details className="text-[13px] text-text-2">
                  <summary className="cursor-pointer">{terminal.terminalId ? t("terminalSaved", { id: terminal.terminalId }) : t("terminalTitle")}</summary>
                  <p className="mt-2 text-[12.5px] text-text-3">{t("terminalHint")}</p>
                  <div className="mt-2 grid gap-3">
                    <Field label={tCard("cardCnpj")} optionalLabel={t("optional")}>{(c) => <Input {...c} inputMode="numeric" placeholder="00.000.000/0000-00" value={terminal.acquirerCnpj} onChange={(event) => savePosTerminal({ ...terminal, acquirerCnpj: maskTaxId(event.target.value) })} />}</Field>
                    <Field label={tCard("cardReceiver")} hint={tCard("cardReceiverHint")} optionalLabel={t("optional")}>{(c) => <Input {...c} inputMode="numeric" placeholder="00.000.000/0000-00" value={terminal.receiverCnpj} onChange={(event) => savePosTerminal({ ...terminal, receiverCnpj: maskTaxId(event.target.value) })} />}</Field>
                    <Field label={tCard("cardTerminal")} optionalLabel={t("optional")}>{(c) => <Input {...c} maxLength={40} value={terminal.terminalId} onChange={(event) => savePosTerminal({ ...terminal, terminalId: event.target.value })} />}</Field>
                  </div>
                </details>
              </div>
            )}
            <Field label={t("customer")} optionalLabel={t("optional")}>
              {(c) => <CustomerPicker id={c.id} onPick={(customer) => { setTaxId(maskTaxId(customer.taxId)); setCustomerName(customer.name); setEmail(customer.email ?? ""); }} />}
            </Field>
            {customerName && taxId && <p className="flex items-center justify-between gap-2 text-[13px] text-text-2" data-testid="pos-customer"><span className="min-w-0 truncate">{customerName}</span><button type="button" className="underline" onClick={() => { setCustomerName(""); setTaxId(""); setEmail(""); }}>{t("customerClear")}</button></p>}
            <Field label={t("taxId")} hint={t("taxIdHint")} optionalLabel={t("optional")}>
              {(c) => <Input {...c} inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={taxId} onChange={(event) => { setTaxId(maskTaxId(event.target.value)); setCustomerName(""); }} />}
            </Field>
            <Field label={t("email")} hint={t("emailHint")} optionalLabel={t("optional")}>
              {(c) => <Input {...c} type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />}
            </Field>
            {loyaltyOn && (
              <div className="grid gap-1 rounded-[10px] border border-border p-3 text-[13px] text-text-2" data-testid="pos-loyalty">
                <p>{t("loyalty.balance", { amount: money(loyaltyCustomer.balanceCents / 100) })}</p>
                {loyaltyCustomer.balanceCents > 0 && grossCents > 1 && (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={useCashback} onChange={(event) => setUseCashback(event.target.checked)} />
                    {t("loyalty.use", { amount: money(usableCashback(loyaltyCustomer.balanceCents, grossCents) / 100) })}
                  </label>
                )}
                {grossCents > 0 && <p className="text-text-3">{t("loyalty.willEarn", { amount: money(cashbackFor(grossCents - cashbackCents, loyaltyCustomer.program.cashbackPercent) / 100) })}</p>}
              </div>
            )}
            {credits && (
              <p role={credits.kind === "ok" ? undefined : "alert"} data-testid="pos-credit" className={`text-[13px] ${credits.kind === "ok" ? "text-text-2" : "text-warn"}`}>
                {credits.kind === "pick" ? t("credit.pick")
                  : credits.kind === "loading" ? t("credit.loading")
                  : credits.kind === "unknown" ? t("credit.unknown")
                  : credits.kind === "off" ? t("credit.off")
                  : credits.kind === "over" ? t("credit.over", { excess: money(credits.excessCents / 100), open: money(credits.account.openCents / 100) })
                  : t("credit.ok", { available: money((credits.account.availableCents ?? 0) / 100), open: money(credits.account.openCents / 100) })}
              </p>
            )}
            <Button onClick={() => void issue()} loading={busy} disabled={cart.length === 0 || shortCash || creditBlocked || productionLocked || !online}>{online ? t("issue", { total: money(total) }) : t("offline.waiting")}</Button>
            <p className="text-center text-[12px] text-text-3">{t("shortcut")}</p>
            <label className="flex items-center justify-center gap-2 text-[12.5px] text-text-2">
              <input type="checkbox" checked={autoPrint} onChange={(event) => saveAutoPrint(event.target.checked)} />
              {t("autoPrint")}
            </label>
            {cart.length > 0 && <Button variant="ghost" onClick={newSale} disabled={busy}>{t("clear")}</Button>}
          </Card>
        </div>
      )}
      <BarcodeScanner open={scanning} continuous status={scanStatus} onCode={scanned} onClose={() => { setScanning(false); search.current?.focus(); }} />
    </div>
  );
}

/** How the message about the issued note reads. */
function statusGroup(status: NfeStatus): "authorized" | "offline" | "rejected" | "waiting" {
  if (status === "authorized") return "authorized";
  if (status === "contingency_pending") return "offline";
  if (status === "rejected" || status === "denied") return "rejected";
  return "waiting";
}
