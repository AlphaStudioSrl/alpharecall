import { useEffect, useMemo, useRef } from "react";
import { useSupportChat } from "@/admin/hooks/use-support-chat";
import { useBackgroundJobs } from "@/admin/hooks/use-background-jobs";
import { useIngestion } from "@/admin/hooks/use-ingestion";
import { useApp } from "@/admin/app-context";
import { useNav } from "@/admin/lib/nav-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { ACTION_TARGET, refreshSupportState, useSupportState } from "@/admin/lib/support-state";
import { SupportPanel } from "./support-panel";
import type { SupportActionRunner } from "./support-action-card";

/**
 * The support side panel: full height at the right of the app, the page stays
 * usable beside it (frame.css narrows the page while it is open); on a phone
 * it takes the whole screen. `threadId` opens that conversation (the bell row
 * and the e-mail link of an operator's reply).
 */
export function SupportChatPopup({ onClose, threadId, closing = false }: { onClose: () => void; threadId?: number | null; closing?: boolean }) {
  const { t, isAdmin } = useApp();
  const { leaf, sections, navigate } = useNav();
  const chat = useSupportChat({ section: leaf.id });
  const state = useSupportState();
  const ingestion = useIngestion();
  const jobs = useBackgroundJobs();
  const isMobile = useIsMobile();
  const ref = useRef<HTMLDivElement>(null);

  // Fresh on every open: the dot may be minutes old.
  useEffect(() => { void refreshSupportState().catch(() => {}); }, []);
  // A sync that ended changes what is wrong and what can be offered.
  const syncStatus = ingestion.status;
  useEffect(() => {
    if (syncStatus === "completed" || syncStatus === "failed") void refreshSupportState().catch(() => {});
  }, [syncStatus]);

  // The conversation asked for by a link, else the one an operator answered while the owner was away.
  const { selectThread } = chat;
  const wanted = threadId ?? state?.unseen_reply?.thread_id ?? null;
  const opened = useRef<number | null>(null);
  useEffect(() => {
    if (!wanted || opened.current === wanted) return;
    opened.current = wanted;
    selectThread(wanted);
  }, [wanted, selectThread]);

  const section = sections.find((item) => item.id === leaf.section);
  const sectionLabel = section ? t(section.labelKey) : "";
  const leafLabel = t(leaf.labelKey);
  const place = useMemo(() => ({
    id: leaf.id,
    label: sectionLabel && leafLabel && sectionLabel !== leafLabel && (section?.leaves.length ?? 0) > 1 ? `${sectionLabel}, ${leafLabel}` : sectionLabel || leafLabel,
  }), [leaf.id, sectionLabel, leafLabel, section?.leaves.length]);

  const progress = jobs.ingestionProgress as { processed?: number; total?: number } | null;
  const run = ingestion.currentRun?.stats;
  const runner: SupportActionRunner = useMemo(() => ({
    // The sync and the settings pages are the administrator's; a team member is only told.
    allowed: isAdmin ? state?.actions ?? [] : [],
    sync: {
      status: syncStatus,
      done: run?.processed_items ?? progress?.processed ?? null,
      total: run?.total_items ?? progress?.total ?? null,
    },
    startSync: () => { void ingestion.startSync({ replace_all: false }); },
    open: (action) => {
      let stayed = false;
      const went = navigate(ACTION_TARGET[action], { onStay: () => { stayed = true; } });
      // The owner kept their unsaved changes: nothing opened, the card stays offered.
      if (stayed) return "stay";
      // On a phone the panel covers the page it just opened.
      if (went && isMobile) onClose();
      return went;
    },
  }), [isAdmin, state?.actions, syncStatus, run?.processed_items, run?.total_items, progress?.processed, progress?.total, ingestion, navigate, isMobile, onClose]);

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLButtonElement>(".ar-chat-header-btn--close")?.focus({ preventScroll: true });
    return () => { if (trigger?.isConnected) trigger.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    if (!isMobile) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [isMobile]);
  return <div ref={ref} className="ar-support-popup ar-support-side" data-closing={closing || undefined} role={isMobile ? "dialog" : "complementary"}
    aria-modal={isMobile || undefined} aria-label={t("support.title")} onKeyDown={(event) => {
    if (event.key === "Escape" && !event.defaultPrevented) { event.stopPropagation(); onClose(); }
    if (isMobile && event.key === "Tab" && !event.defaultPrevented && event.currentTarget.contains(event.target as Node)) {
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]'))
        .filter(el => el.getClientRects().length && !el.closest("[hidden]"));
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  }}><SupportPanel chat={chat} onDismiss={onClose} place={place} state={state} runner={runner} /></div>;
}
