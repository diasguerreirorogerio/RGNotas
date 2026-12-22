"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { salesTeam as api, type SalesProduct } from "@/lib/api";
import { shrinkPhoto } from "@/lib/sales-team";
import { useApiErrorText } from "@/lib/use-api-error";

const PAGE = 30;

function Thumb({ companyId, product }: { companyId: string; product: SalesProduct }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!product.photo) return;
    let active = true;
    api.photo(companyId, product.id).then((p) => { if (active) setSrc(`data:${p.mime};base64,${p.content}`); }).catch(() => {});
    return () => { active = false; };
  }, [companyId, product.id, product.photo]);
  return (
    <span className="flex h-12 w-12 flex-none items-center justify-center overflow-hidden rounded-lg border border-border bg-active text-text-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- the bytes come from the API, not from a URL */}
      {product.photo && src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={18} aria-hidden />}
    </span>
  );
}

/** The photos the salesperson shows to the customer in the app's catalog. */
export function PhotosTab({ companyId }: { companyId: string }) {
  const t = useTranslations("SalesTeam");
  const toast = useToast();
  const apiError = useApiErrorText();
  const [products, setProducts] = useState<SalesProduct[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [missing, setMissing] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api.products(companyId, controller.signal)
      .then((list) => { setProducts(list); setError(null); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setProducts([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const setPhoto = (id: string, photo: string | null) => setProducts((list) => list?.map((p) => (p.id === id ? { ...p, photo } : p)) ?? null);

  async function upload(product: SalesProduct, file: File | undefined) {
    if (!file) return;
    setBusy(product.id);
    let content: string;
    try { content = await shrinkPhoto(file); }
    catch { toast.error(t("photos.invalid")); setBusy(null); return; }
    try {
      const saved = await api.savePhoto(companyId, product.id, content);
      setPhoto(product.id, saved.version);
      toast.success(t("photos.saved"));
    } catch (cause) { toast.error(apiError(cause, t("actionFailed"))); }
    finally { setBusy(null); }
  }

  async function remove(product: SalesProduct) {
    setBusy(product.id);
    try { await api.removePhoto(companyId, product.id); setPhoto(product.id, null); toast.success(t("photos.removed")); }
    catch (cause) { toast.error(apiError(cause, t("actionFailed"))); }
    finally { setBusy(null); }
  }

  if (!products) return <DataTableSkeleton label={t("loading")} />;
  const needle = text.trim().toLowerCase();
  const found = products.filter((p) => (!missing || !p.photo) && (!needle || `${p.description} ${p.code ?? ""}`.toLowerCase().includes(needle)));

  const columns: Column<SalesProduct>[] = [
    { id: "product", header: t("photos.product"), primary: true, cell: (p) => <span className="flex items-center gap-3"><Thumb companyId={companyId} product={p} /><span className="font-medium text-text">{p.description}</span></span> },
    {
      id: "actions", header: t("photos.photo"), action: true, align: "right",
      cell: (p) => (
        <span className="flex justify-end gap-1">
          <label className="btn btn-secondary cursor-pointer" aria-disabled={busy === p.id}>
            {p.photo ? t("photos.change") : t("photos.add")}
            <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={busy === p.id} aria-label={t("photos.addFor", { name: p.description })} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void upload(p, file); }} />
          </label>
          {p.photo && <Button variant="ghost" disabled={busy === p.id} onClick={() => void remove(p)} aria-label={t("photos.removeFor", { name: p.description })}>{t("photos.remove")}</Button>}
        </span>
      ),
    },
  ];

  return (
    <section className="flex flex-col gap-3" aria-label={t("tab.photos")}>
      <div className="flex flex-wrap items-end gap-4 text-[13px]">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1"><span className="text-text-3">{t("photos.search")}</span><Input type="search" value={text} onChange={(e) => { setText(e.target.value); setShown(PAGE); }} /></label>
        <label className="flex min-h-10 items-center gap-2 text-text-2"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={missing} onChange={(e) => setMissing(e.target.checked)} />{t("photos.only")}</label>
      </div>
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {found.length ? <DataTable columns={columns} rows={found.slice(0, shown)} rowKey={(p) => p.id} caption={t("tab.photos")} /> : !error && <EmptyState icon={ImageIcon} title={t("photos.empty")} />}
      {found.length > shown && <Button variant="ghost" className="self-center" onClick={() => setShown((n) => n + PAGE)}>{t("customers.more")}</Button>}
      <p className="text-[12.5px] text-text-4">{t("photos.hint")}</p>
    </section>
  );
}
