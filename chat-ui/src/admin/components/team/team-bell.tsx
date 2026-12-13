/**
 * The bell's rows for the team's targets (Business): a case whose first reply or resolution
 * is close to its target, or past it. The API lists the cases that concern this person (their
 * own; for an administrator also those with no owner) as they stand now, so a row leaves by
 * itself once the case is answered or resolved. Read state lives in this browser, per alert
 * key (case, cycle, target, stage): the "missed" row of a case read as "close" is new again.
 */
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { useNavigate } from "@/admin/lib/nav-context";
import { cn } from "@/admin/lib/utils";
import { Clock } from "@/components/icons";
import { useTeamAlerts } from "@/admin/hooks/use-team";
import { formatSpan, unreadAlerts, type TeamAlert } from "./team-model";

const CHANGED = "ar:team-alert-read";
const KEEP = 300;

function storageKey(): string {
  const config = window.AlphaRecallAdmin as (typeof window.AlphaRecallAdmin & { currentUser?: { id: number } }) | undefined;
  return `ar-team-alerts-read:${config?.siteUrl ?? ""}:${config?.settings?.tenant_id ?? ""}:${config?.currentUser?.id ?? ""}`;
}

function readKeys(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey()) || "[]");
    return Array.isArray(stored) ? stored.map(String) : [];
  } catch {
    return [];
  }
}

function useRead(): { read: Set<string>; mark: (keys: string[]) => void } {
  const [, tick] = useState(0);
  useEffect(() => {
    const bump = () => tick((n) => n + 1);
    window.addEventListener(CHANGED, bump);
    return () => window.removeEventListener(CHANGED, bump);
  }, []);
  const mark = useCallback((keys: string[]) => {
    try {
      const all = [...new Set([...readKeys(), ...keys])].slice(-KEEP);
      localStorage.setItem(storageKey(), JSON.stringify(all));
    } catch {
      // Private browsing: the rows stay unread, nothing else breaks.
    }
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return { read: new Set(readKeys()), mark };
}

/** How many unread target alerts the bell's count adds. */
export function useTeamAlertCount(): number {
  const alerts = useTeamAlerts();
  const { read } = useRead();
  return unreadAlerts(alerts, read).length;
}

/** Whether the bell has any of these rows (read or not), for its empty state. */
export function useTeamAlertsShown(): boolean {
  return useTeamAlerts().length > 0;
}

function alertText(alert: TeamAlert, t: (key: string) => string): string {
  const key = `teamScale.bell.${alert.target}.${alert.stage}`;
  return interpolate(t(key), { reference: alert.reference, time: formatSpan(alert.remaining_seconds, t) });
}

export function TeamAlertRows({ onOpen }: { onOpen: () => void }) {
  const { t } = useApp();
  const navigate = useNavigate();
  const alerts = useTeamAlerts();
  const { read, mark } = useRead();
  if (!alerts.length) return null;
  return (
    <>
      {alerts.map((alert) => {
        const seen = read.has(alert.key);
        return (
          <button
            key={alert.key}
            type="button"
            data-team-alert={alert.stage}
            className={cn("flex items-start gap-2.5 px-3 py-2.5 transition-colors cursor-pointer hover:bg-muted/60 w-full text-left", !seen && "bg-muted/40")}
            onClick={() => { mark([alert.key]); onOpen(); navigate("inbox/conversazioni", { params: { thread: String(alert.conversation_id) } }); }}
          >
            <div className={cn("mt-0.5 shrink-0", alert.stage === "missed" ? "text-red-500" : "text-amber-500")}><Clock className="size-4" aria-hidden="true" /></div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={cn("text-xs font-semibold", seen ? "text-muted-foreground" : "text-foreground")}>
                  {t(`teamScale.bell.title.${alert.stage}`)}
                </span>
                {!seen && <span className="size-1.5 rounded-full bg-primary shrink-0" />}
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{alertText(alert, t)}</p>
              {alert.unassigned && <p className="text-[length:var(--ar-fs-2xs)] text-muted-foreground mt-0.5">{t("teamScale.bell.unassigned")}</p>}
            </div>
          </button>
        );
      })}
    </>
  );
}

/** "Segna tutto come letto" of the bell covers these rows too. */
export function useMarkTeamAlertsRead(): () => void {
  const alerts = useTeamAlerts();
  const { mark } = useRead();
  return useCallback(() => mark(alerts.map((alert) => alert.key)), [alerts, mark]);
}
