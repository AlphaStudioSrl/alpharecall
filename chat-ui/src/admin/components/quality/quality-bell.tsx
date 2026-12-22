/**
 * The bell's item for test questions: "N domande di prova non trovano più la loro
 * pagina", when a content sync left questions failing that passed before. It links
 * to Prova's Controlli panel (prova-checks.tsx). Administrators only (the route is theirs). Read state
 * lives in this browser, keyed by when the newest regression began: a later sync
 * that breaks something else shows it again.
 */
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { formatRelativeTime } from "@/admin/lib/format";
import { useNavigate } from "@/admin/lib/nav-context";
import { cn } from "@/admin/lib/utils";
import { AlertTriangle } from "@/components/icons";
import { QUALITY_CHANGED } from "@/admin/hooks/use-quality";
import { alertText, qualityAlert, type QualityAlert, type TestSummary } from "./quality-model";

const POLL_MS = 5 * 60 * 1000;
const CHANGED = "ar:quality-alert-read";

function storageKey(): string {
  const config = window.AlphaRecallAdmin as (typeof window.AlphaRecallAdmin & { currentUser?: { id: number } }) | undefined;
  return `ar-quality-alert-read:${config?.siteUrl ?? ""}:${config?.settings?.tenant_id ?? ""}:${config?.currentUser?.id ?? ""}`;
}

function readId(): string {
  try {
    return localStorage.getItem(storageKey()) || "";
  } catch {
    return "";
  }
}

// One poll for the row and the count, whichever mounts.
let current: QualityAlert | null = null;
let users = 0;
let timer: number | null = null;
const listeners = new Set<() => void>();

async function refresh() {
  try {
    const summary = await apiFetch<TestSummary & { allowed?: boolean }>("/quality/summary", { cache: "reload" });
    current = qualityAlert(summary);
  } catch {
    // An older plugin or API, or a moment offline: the bell keeps what it had.
    return;
  }
  for (const listener of listeners) listener();
}

function join(listener: () => void): () => void {
  listeners.add(listener);
  users += 1;
  if (users === 1) {
    void refresh();
    timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, POLL_MS);
    window.addEventListener(QUALITY_CHANGED, refresh);
  }
  return () => {
    listeners.delete(listener);
    users -= 1;
    if (users === 0) {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
      window.removeEventListener(QUALITY_CHANGED, refresh);
    }
  };
}

function useQualityAlert(): { alert: QualityAlert | null; read: boolean; markRead: () => void } {
  const { isAdmin } = useApp();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    const bump = () => tick((n) => n + 1);
    const leave = join(bump);
    window.addEventListener(CHANGED, bump);
    return () => { leave(); window.removeEventListener(CHANGED, bump); };
  }, [isAdmin]);
  const alert = isAdmin ? current : null;
  const markRead = useCallback(() => {
    if (!alert) return;
    try {
      localStorage.setItem(storageKey(), alert.id);
    } catch {
      // Private browsing: the item stays unread, nothing else breaks.
    }
    window.dispatchEvent(new Event(CHANGED));
  }, [alert]);
  return { alert, read: !!alert && readId() === alert.id, markRead };
}

/** How many unread things the test questions add to the bell's count. */
export function useQualityAlertCount(): number {
  const { alert, read } = useQualityAlert();
  return alert && !read ? 1 : 0;
}

/** Whether the bell has this row at all (read or not), for its empty state. */
export function useQualityAlertShown(): boolean {
  return useQualityAlert().alert !== null;
}

export function QualityAlertRow({ onOpen }: { onOpen: () => void }) {
  const { t } = useApp();
  const navigate = useNavigate();
  const { alert, read, markRead } = useQualityAlert();
  if (!alert) return null;
  return (
    <button
      type="button"
      data-quality-alert
      className={cn("flex items-start gap-2.5 px-3 py-2.5 transition-colors cursor-pointer hover:bg-muted/60 w-full text-left", !read && "bg-muted/40")}
      onClick={() => { markRead(); onOpen(); navigate("assistente/prova", { params: { panel: "controlli" } }); }}
    >
      <div className="mt-0.5 shrink-0 text-amber-500"><AlertTriangle className="size-4" aria-hidden="true" /></div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className={cn("text-xs font-semibold", read ? "text-muted-foreground" : "text-foreground")}>{t("quality.bell.title")}</span>
          {!read && <span className="size-1.5 rounded-full bg-primary shrink-0" />}
        </div>
        <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{alertText(t, alert)}</p>
        <p className="text-[length:var(--ar-fs-2xs)] text-muted-foreground mt-0.5">{formatRelativeTime(alert.at)}</p>
      </div>
    </button>
  );
}

/** "Segna tutto come letto" of the bell covers this row too. */
export function useMarkQualityAlertRead(): () => void {
  return useQualityAlert().markRead;
}
