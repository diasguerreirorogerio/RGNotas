"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { platformAdmin, type PlatformSystemStatus, type SystemBuild, type SystemCheckLevel } from "@/lib/platform-admin";

const BADGE: Record<SystemCheckLevel, BadgeVariant> = { ok: "accent", warning: "warn", error: "danger" };
const REFRESH_MS = 60_000;

export default function AdminSystemPage() {
  const t = useTranslations("Admin.system");
  const tc = useTranslations("Admin.common");
  const locale = useLocale();
  const [status, setStatus] = useState<PlatformSystemStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const when = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleString(locale === "pt" ? "pt-BR" : "en-US") : t("unknown");

  const bytes = (value: number | null | undefined) => {

    if (value === null || value === undefined) return t("unknown");

    const units = ["B", "KB", "MB", "GB", "TB"];

    let n = value;

    let i = 0;

    while (n >= 1024 && i < units.length - 1) {

      n /= 1024;

      i += 1;

    }

    return `${new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { maximumFractionDigits: 1 }).format(n)} ${units[i]}`;

  };

  const load = useCallback((signal?: AbortSignal) => {
    platformAdmin.system(signal).then(
      (value) => { setStatus(value); setFailed(false); },
      () => { if (!signal?.aborted) setFailed(true); },
    );
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const timer = setInterval(() => load(controller.signal), REFRESH_MS);
    return () => { controller.abort(); clearInterval(timer); };
  }, [load]);

  const hint = (code: string, level: SystemCheckLevel, detail?: string) => {
    if (code === "backup" && level === "ok" && detail) return t("hint.lastBackup", { when: when(detail) });
    if (code === "retention" && level === "ok") return detail ? t("hint.retentionOk", { when: when(detail) }) : t("hint.retentionNever");
    if (level === "ok") return null;
    if (code === "worker" && !detail) return t("hint.workerNever");
    if (code === "backup" && !detail) return t("hint.backupNever");
    if (code === "backup") return t("hint.backup", { detail: when(detail) });
    if (code === "migrations" && detail === "db") return t("hint.migrationsDb");
    return t(`hint.${code}` as "hint.api", { detail: detail ?? "" });
  };

  const rows: { label: string; build: SystemBuild | null; at?: string }[] = status
    ? [
        { label: t("checks.api"), build: status.api, at: status.api?.at },
        { label: "Worker", build: status.worker, at: status.worker?.at },
      ]
    : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        subtitle={t("description")}
        actions={<Button variant="secondary" onClick={() => load()}>{t("refresh")}</Button>}
      />
      {failed && !status ? (
        <Card><EmptyState tone="danger" title={tc("loadFailed")} /></Card>
      ) : !status ? (
        <Card className="p-5 text-text-3">…</Card>
      ) : (
        <>
          <Card className="flex flex-col gap-1 p-5">
            <div className="flex items-center gap-3">
              <Badge variant={BADGE[status.level]}>{t(`level.${status.level}`)}</Badge>
              <span className="font-medium text-text">{t(`overall.${status.level}`)}</span>
            </div>
            <p className="text-[13px] text-text-3">{t("checkedAt", { when: when(status.checkedAt) })}</p>
          </Card>
          <Card className="divide-y divide-border">
            {status.checks.map((check) => (
              <div key={check.code} className="flex flex-col gap-1 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="font-medium text-text">{t(`checks.${check.code}`)}</p>
                  {hint(check.code, check.level, check.detail) && (
                    <p className="text-[13px] text-text-3">{hint(check.code, check.level, check.detail)}</p>
                  )}
                </div>
                <Badge variant={BADGE[check.level]}>{t(`level.${check.level}`)}</Badge>
              </div>
            ))}
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 font-semibold text-text">{t("resources.title")}</h2>
            <dl className="grid gap-3 text-[13.5px] sm:grid-cols-3">
              <div>
                <dt className="text-text-3">{t("resources.database")}</dt>
                <dd className="text-text">{bytes(status.resources.databaseBytes)}</dd>
              </div>
              <div>
                <dt className="text-text-3">{t("resources.redis")}</dt>
                <dd className="text-text">
                  {status.resources.redisMaxBytes
                    ? t("resources.used", { used: bytes(status.resources.redisUsedBytes), limit: bytes(status.resources.redisMaxBytes) })
                    : t("resources.noLimit", { used: bytes(status.resources.redisUsedBytes) })}
                </dd>
              </div>
              <div>
                <dt className="text-text-3">{t("resources.disk")}</dt>
                <dd className="text-text">{t("resources.free", { free: bytes(status.resources.diskFreeBytes), total: bytes(status.resources.diskTotalBytes) })}</dd>
              </div>
            </dl>
            {status.resources.largestTables.length > 0 && (
              <>
                <h3 className="mb-1 mt-4 text-[13px] text-text-3">{t("resources.largest")}</h3>
                <ul className="text-[13.5px]">
                  {status.resources.largestTables.map((row) => (
                    <li key={row.table} className="flex justify-between border-t border-border py-1.5">
                      <code>{row.table}</code>
                      <span className="tabular-nums">{bytes(row.bytes)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
          <Card className="overflow-x-auto p-5">
            <h2 className="mb-3 font-semibold text-text">{t("versions")}</h2>
            <table className="w-full text-[13.5px]">
              <thead className="text-left text-text-3">
                <tr>
                  <th className="pb-2 pr-4 font-normal">{t("process")}</th>
                  <th className="pb-2 pr-4 font-normal">{t("commit")}</th>
                  <th className="pb-2 pr-4 font-normal">{t("migration")}</th>
                  <th className="pb-2 pr-4 font-normal">{t("host")}</th>
                  <th className="pb-2 pr-4 font-normal">{t("startedAt")}</th>
                  <th className="pb-2 font-normal">{t("lastBeat")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label} className="border-t border-border">
                    <td className="py-2 pr-4">{row.label}</td>
                    <td className="py-2 pr-4"><code>{row.build?.commit ?? t("unknown")}</code></td>
                    <td className="py-2 pr-4"><code>{row.build?.latestMigration ?? t("unknown")}</code></td>
                    <td className="py-2 pr-4">{row.build?.host ?? t("unknown")}</td>
                    <td className="py-2 pr-4">{when(row.build?.startedAt)}</td>
                    <td className="py-2">{when(row.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-[13px] text-text-3">
              {t("applied")}: <code>{status.appliedMigration ?? t("unknown")}</code>
            </p>
          </Card>
          <p className="text-[13px] text-text-3">{t("alerts")}</p>
        </>
      )}
    </div>
  );
}
