"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import { Card } from "@/components/ui/card";

/** Published with the panel, in `public/rg-vendas`; the app reads the same file to know of a new version. */
const RELEASE_URL = "/rg-vendas/versao.json";

/** The download of the app: for the manager here, and for the salesperson on the panel's first page. */
export function SalesAppCard({ own = false }: { own?: boolean }) {
  const t = useTranslations("SalesTeam");
  const [release, setRelease] = useState<{ version: string; file: string } | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    fetch(RELEASE_URL, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ version: string; file: string }>) : null))
      .then((value) => { if (active) setRelease(value); })
      .catch(() => { if (active) setRelease(null); });
    return () => { active = false; };
  }, []);

  return (
    <Card className="flex max-w-[560px] flex-col gap-3 p-5">
      <h2 className="text-[17px] font-semibold text-text">{t("app.title")}</h2>
      <p className="text-[14px] text-text-2">{t(own ? "app.ownBody" : "app.body")}</p>
      {release && (
        <>
          <a className="btn btn-primary self-start" href={`/rg-vendas/${release.file}`} download><Download size={15} aria-hidden /> {t("app.download")}</a>
          <p className="text-[12.5px] text-text-3">{t("app.version", { version: release.version })}</p>
        </>
      )}
      {release === null && <p className="text-[13px] text-text-3">{t("app.missing")}</p>}
    </Card>
  );
}

/** Where the salesperson downloads the app, and what has to be ready first. */
export function AppTab() {
  const t = useTranslations("SalesTeam");
  return (
    <section className="grid gap-4 md:grid-cols-2" aria-label={t("tab.app")}>
      <SalesAppCard />
      <Card className="flex flex-col gap-3 p-5">
        <h2 className="text-[17px] font-semibold text-text">{t("app.steps")}</h2>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-[14px] text-text-2"><li>{t("app.step1")}</li><li>{t("app.step2")}</li><li>{t("app.step3")}</li></ol>
      </Card>
    </section>
  );
}
