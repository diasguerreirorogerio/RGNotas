"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { startRegistration } from "@simplewebauthn/browser";
import { ApiError, passkeys as passkeysApi, type Passkey } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useApiErrorText } from "@/lib/use-api-error";
import { usePasskeySupport } from "@/lib/passkey-support";

type Editing = { kind: "none" } | { kind: "rename"; id: string; name: string } | { kind: "remove"; id: string };

const nameInput =
  "w-full max-w-[260px] rounded-[10px] border border-border bg-surface px-3 py-1.5 text-[13px] text-text outline-none focus:border-accent/60";

function when(value: string, locale: string): string {
  return new Date(value).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { dateStyle: "short", timeStyle: "short" });
}

/** The browser prompt was closed or timed out: not an error worth a toast. */
function cancelledByPerson(cause: unknown): boolean {
  return cause instanceof Error && (cause.name === "NotAllowedError" || cause.name === "AbortError");
}

/** Settings → Passkeys: sign in with the fingerprint, face or PIN of the phone or computer. */
export function PasskeysCard() {
  const t = useTranslations("Passkeys");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { error: toastError, success } = useToast();
  const [items, setItems] = useState<Passkey[] | null>(null);
  const [hidden, setHidden] = useState(false);
  const supported = usePasskeySupport();
  const [editing, setEditing] = useState<Editing>({ kind: "none" });
  const [busy, setBusy] = useState(false);

  const load = useCallback((isCancelled: () => boolean = () => false) => {
    passkeysApi.list()
      .then((value) => { if (!isCancelled()) setItems(value); })
      // "View as the customer" and other borrowed sessions cannot manage passkeys.
      .catch((cause: unknown) => { if (!isCancelled() && cause instanceof ApiError && cause.status === 403) setHidden(true); });
  }, []);
  useEffect(() => {
    let cancelled = false;
    load(() => cancelled);
    return () => { cancelled = true; };
  }, [load]);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await action(); } catch (cause) { if (!cancelledByPerson(cause)) toastError(apiError(cause, t("errors.generic"))); } finally { setBusy(false); }
  };
  const add = () => run(async () => {
    const { challengeId, options } = await passkeysApi.registerOptions();
    const answer = await startRegistration({ optionsJSON: options });
    await passkeysApi.register(challengeId, answer);
    success(t("addedToast")); load();
  });
  const saveName = () => run(async () => {
    if (editing.kind !== "rename") return;
    await passkeysApi.rename(editing.id, editing.name.trim());
    setEditing({ kind: "none" }); success(t("renamedToast")); load();
  });
  const remove = () => run(async () => {
    if (editing.kind !== "remove") return;
    await passkeysApi.remove(editing.id);
    setEditing({ kind: "none" }); success(t("removedToast")); load();
  });

  if (hidden) return null;
  const full = (items?.length ?? 0) >= 10;

  return (
    <section aria-labelledby="passkeys-title" className="dash-in flex flex-col gap-4 rounded-[12px] border border-border p-5">
      <div className="flex flex-col gap-1">
        <h2 id="passkeys-title" className="text-[14px] font-medium text-text">{t("title")}</h2>
        <p className="text-[13px] text-text-3">{t("description")}</p>
        {!supported && <p className="text-[12.5px] text-text-4">{t("unsupported")}</p>}
      </div>

      {items && items.length === 0 && <p className="text-[13px] text-text-4">{t("empty")}</p>}
      {items && items.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13.5px] font-medium text-text">{item.name}</span>
                {item.synced && <Badge variant="gray">{t("synced")}</Badge>}
              </div>
              <p className="text-[12.5px] text-text-4">
                {t("createdAt", { date: when(item.createdAt, locale) })} · {item.lastUsedAt ? t("lastUsed", { date: when(item.lastUsedAt, locale) }) : t("neverUsed")}
              </p>
              {editing.kind === "rename" && editing.id === item.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    aria-label={t("nameLabel")}
                    className={nameInput}
                    maxLength={60}
                    value={editing.name}
                    onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                    onKeyDown={(event) => { if (event.key === "Enter" && editing.name.trim()) { event.preventDefault(); void saveName(); } }}
                  />
                  <Button size="sm" loading={busy} disabled={!editing.name.trim()} onClick={() => void saveName()}>{t("save")}</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing({ kind: "none" })}>{t("cancel")}</Button>
                </div>
              ) : editing.kind === "remove" && editing.id === item.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] text-text-2">{t("removeConfirm")}</span>
                  <Button size="sm" variant="danger" loading={busy} onClick={() => void remove()}>{t("remove")}</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing({ kind: "none" })}>{t("cancel")}</Button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "rename", id: item.id, name: item.name })}>{t("rename")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "remove", id: item.id })}>{t("remove")}</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {items && supported && (
        <div className="flex flex-col gap-1">
          <div><Button loading={busy} disabled={full} onClick={() => void add()}>{t("add")}</Button></div>
          {full && <p className="text-[12.5px] text-text-4">{t("limitReached")}</p>}
        </div>
      )}
    </section>
  );
}
