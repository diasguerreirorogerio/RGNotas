"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/i18n-helpers";
import { platformAdmin, type PlatformAccountNote } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

/** Internal notes of the team about an account ("called on WhatsApp on 02/12"). Never shown to it. */
export function AccountNotes({ tenantId, notes }: { tenantId: string; notes: PlatformAccountNote[] }) {
  const t = useTranslations("Admin.notes");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [list, setList] = useState(notes);
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    const text = body.trim();
    if (!text || saving) return;
    setSaving(true); setError(null);
    try {
      const note = await platformAdmin.addAccountNote(tenantId, { body: text });
      setList((current) => [note, ...current]);
      setBody("");
    } catch (cause) { setError(apiError(cause, t("error"))); }
    finally { setSaving(false); }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <label className="sr-only" htmlFor={`note-${tenantId}`}>{t("new")}</label>
        <textarea id={`note-${tenantId}`} className="field min-h-[64px]" placeholder={t("placeholder")} value={body} maxLength={2000} onChange={(event) => setBody(event.target.value)} />
        {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
        <div><Button variant="secondary" size="sm" disabled={!body.trim()} loading={saving} onClick={() => void add()}>{t("add")}</Button></div>
      </div>
      {list.length === 0 ? <p className="text-sm text-text-3">{t("empty")}</p> : (
        <ul className="flex flex-col gap-2">
          {list.map((note) => (
            <li key={note.id} className="rounded-[10px] border border-border p-3 text-[13.5px]">
              <p className="whitespace-pre-wrap text-text">{note.body}</p>
              <p className="mt-1 text-[12px] text-text-4">{t("by", { author: note.authorEmail, date: formatDate(note.createdAt, locale) })}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
