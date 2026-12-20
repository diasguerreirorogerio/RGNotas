"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { collectAll, companies as companiesApi, onlineStore } from "@/lib/api";
import { getNfe, type NfeDocument, type NfeKind } from "@/lib/nfe";
import { complementFromDocument, emptyForm, fromDocument, returnFromDocument, type NfeFormState } from "@/lib/nfe-form";
import { emptyNfceForm, fromNfceDocument } from "@/lib/nfce-form";
import { onlineOrderToNfeForm, unmatchedItems, type OnlineOrder } from "@/lib/online-store";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";
import { NfceForm } from "@/components/nfe/nfce-form";
import { NfeForm } from "@/components/nfe/nfe-form";
import { DetailSkeleton } from "@/components/ui/detail-skeleton";
import { PageHeader } from "@/components/ui/page-header";

export default function NewNfePage() {
  return <Suspense><NewNfe /></Suspense>;
}

/**
 * A new NF-e or consumer sale (NFC-e), or (with `?resubmit=<id>`) a rejected note filled in to be
 * fixed and sent again, or (with `?from=<id>`) a copy of a note, filled in to be reviewed and issued as
 * a new one. With `&purpose=return` or `&purpose=complement` the copy becomes the devolução or the
 * complementar of that authorized NF-e. The chooser lets the person pick one; `?type=nfce` opens on the sale.
 * With `?online=<id>` the NF-e is filled with a paid order of the online store, linked to the note once it is accepted.
 */
function NewNfe() {
  const t = useTranslations("Nfe.new");
  const tc = useTranslations("Nfe.consumer");
  const apiError = useApiErrorText();
  const params = useSearchParams();
  const resubmitId = params.get("resubmit") ?? undefined;
  const copyId = resubmitId ? undefined : (params.get("from") ?? undefined);
  const sourceId = resubmitId ?? copyId;
  const purposeParam = copyId ? params.get("purpose") : null;
  const purpose = purposeParam === "return" || purposeParam === "complement" ? purposeParam : null;
  const onlineId = sourceId ? undefined : (params.get("online") ?? undefined);
  const [online, setOnline] = useState<OnlineOrder | null>(null);
  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [doc, setDoc] = useState<NfeDocument | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [chosen, setChosen] = useState<NfeKind>(params.get("type") === "nfce" ? "nfce" : "nfe");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    Promise.all([
      collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, abort.signal)),
      sourceId ? getNfe(sourceId, abort.signal) : Promise.resolve(null),
      onlineId ? onlineStore.order(onlineId, abort.signal) : Promise.resolve(null),
    ])
      .then(([rows, found, fromStore]) => {
        if (abort.signal.aborted) return;
        setCompanies(rows);
        setDoc(found);
        setOnline(fromStore);
        setLoaded(true);
      })
      .catch((cause) => { if (!abort.signal.aborted) setError(apiError(cause, t("failed"))); });
    return () => abort.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts change with the language, not with the data
  }, [sourceId, onlineId]);

  // The kind is a fact of the note being fixed; otherwise the person chooses.
  // A devolução of a NFC-e is an NF-e de entrada.
  const kind: NfeKind = doc ? (purpose === "return" ? "nfe" : doc.type) : chosen;
  const chooser = !sourceId;
  const only = companies && companies.length === 1 ? companies[0].id : "";
  // An order of the store that already became a note is not issued twice from here.
  const usableOnline = online && online.status === "pending" ? online : null;
  const nfeInitial: NfeFormState | null = loaded ? (doc && purpose === "return" ? returnFromDocument(doc) : doc && doc.type === "nfe" ? (purpose === "complement" ? complementFromDocument(doc) : fromDocument(doc)) : usableOnline ? onlineOrderToNfeForm(usableOnline) : emptyForm(only)) : null;
  /** Links the store's order to the note just accepted; the note stands even when the link fails. */
  const linkOnline = usableOnline ? async (documentId: string) => { try { await onlineStore.linkNote(usableOnline.id, documentId); } catch { /* the note stands; the order stays pending */ } } : undefined;
  const title = kind === "nfce"
    ? (resubmitId ? tc("resubmitTitle") : copyId ? tc("copyTitle") : tc("title"))
    : resubmitId ? t("resubmitTitle") : purpose === "return" ? t("returnTitle") : purpose === "complement" ? t("complementTitle") : copyId ? t("copyTitle") : t("title");
  const subtitle = kind === "nfce"
    ? (resubmitId ? tc("resubmitSubtitle") : copyId ? tc("copySubtitle") : tc("subtitle"))
    : resubmitId ? t("resubmitSubtitle") : purpose === "return" ? t(doc?.type === "nfce" ? "returnCounterSubtitle" : "returnSubtitle") : purpose === "complement" ? t("complementSubtitle") : copyId ? t("copySubtitle") : t("subtitle");

  return (
    <div className="flex max-w-[900px] flex-col gap-6">
      <PageHeader title={title} subtitle={subtitle} />
      {chooser && (
        <div role="radiogroup" aria-label={tc("typeTitle")} className="flex flex-wrap gap-3">
          {(["nfe", "nfce"] as const).map((value) => (
            <label key={value} className={`flex cursor-pointer items-center gap-2 rounded-[12px] border px-4 py-2.5 text-sm ${chosen === value ? "border-accent text-text" : "border-border text-text-3"}`}>
              <input type="radio" name="kind" className="sr-only" checked={chosen === value} onChange={() => setChosen(value)} aria-label={value === "nfce" ? tc("typeNfce") : tc("typeNfe")} />
              <span aria-hidden>{value === "nfce" ? tc("typeNfce") : tc("typeNfe")}</span>
            </label>
          ))}
        </div>
      )}
      {usableOnline && <p className="banner banner-info">{t("fromOnline", { number: usableOnline.externalNumber ?? usableOnline.externalId, name: usableOnline.customer.name })}{unmatchedItems(usableOnline).length > 0 ? ` ${t("onlineUnmatched", { count: unmatchedItems(usableOnline).length })}` : ""}</p>}
      {online && online.status !== "pending" && <p role="alert" className="banner banner-warn">{t("onlineDone", { number: online.externalNumber ?? online.externalId })}</p>}
      {error ? <p role="alert" className="banner banner-danger">{error}</p>
        : !companies || !loaded ? <DetailSkeleton label={t("loading")} />
        : kind === "nfce"
          ? <NfceForm key="nfce" companies={companies} initial={doc && doc.type === "nfce" ? fromNfceDocument(doc) : emptyNfceForm(only)} resubmitId={resubmitId} />
          : <NfeForm key={`nfe-${purpose ?? "plain"}`} companies={companies} initial={nfeInitial!} resubmitId={resubmitId} onAccepted={linkOnline} />}
    </div>
  );
}
