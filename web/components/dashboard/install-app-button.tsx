"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";

/** The event Chrome, Edge and Android fire when the site can be installed. Not in the DOM typings. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** True when the dashboard already runs as an installed app (its own window). */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const navigatorStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return navigatorStandalone || Boolean(window.matchMedia?.("(display-mode: standalone)").matches);
}

/**
 * "Instalar o app" in the sidebar. It appears only when the browser offers to install the
 * dashboard (Chrome, Edge, Android) and the dashboard is not already installed; Safari on the
 * iPhone has no such event, so the button never shows there (Compartilhar → Adicionar à Tela de
 * Início still works, with the manifest and the Apple tags).
 */
export function InstallAppButton() {
  const t = useTranslations("Sidebar");
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (isStandalone()) return;
    const onPrompt = (event: Event) => {
      // Keep the browser's mini bar away: the sidebar button asks at the right moment.
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setPromptEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!promptEvent) return null;

  const install = async () => {
    const event = promptEvent;
    // The event can only be used once, whatever the person answers.
    setPromptEvent(null);
    await event.prompt();
    await event.userChoice.catch(() => undefined);
  };

  return (
    <button
      type="button"
      onClick={install}
      className="mx-1 flex cursor-pointer items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-left text-[13.5px] text-text-2 transition-colors hover:bg-white/5 hover:text-text"
    >
      <Download size={16} aria-hidden />
      <span>{t("installApp")}</span>
    </button>
  );
}
