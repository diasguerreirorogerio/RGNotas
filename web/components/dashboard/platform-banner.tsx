"use client";

import { useEffect, useState } from "react";
import { Megaphone, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { platformStatus, type PlatformStatus } from "@/lib/platform-status";

const POLL_MS = 60_000;

/**
 * The notice the platform team set in Admin → Comunicação, on top of every dashboard page. It can
 * be closed until the text changes. Also tells the layout when maintenance mode is on.
 */
export function PlatformBanner({ onMaintenance }: { onMaintenance?: (message: string | null) => void }) {
  const t = useTranslations("PlatformBanner");
  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [closed, setClosed] = useState<string | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const next = await platformStatus(abort.signal);
        if (abort.signal.aborted) return;
        setStatus(next);
        if (next.maintenance.enabled) onMaintenance?.(next.maintenance.message);
      } catch {
        // No status, no banner: the dashboard keeps working.
      }
      if (!abort.signal.aborted) timer = setTimeout(() => void load(), POLL_MS);
    };
    void load();
    return () => { abort.abort(); clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const banner = status?.banner;
  if (!banner || closed === banner.message) return null;
  return (
    <div role="status" className={`banner ${banner.level === "warning" ? "banner-warn" : "banner-info"} mb-5 flex items-start gap-3`}>
      <Megaphone aria-hidden size={16} className="mt-0.5 shrink-0" />
      <p className="min-w-0 flex-1 whitespace-pre-line">{banner.message}</p>
      <button type="button" aria-label={t("close")} className="shrink-0 opacity-70 hover:opacity-100" onClick={() => setClosed(banner.message)}>
        <X aria-hidden size={16} />
      </button>
    </div>
  );
}
