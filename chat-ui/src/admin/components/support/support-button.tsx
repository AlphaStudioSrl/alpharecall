import { LifeBuoy } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { OPEN_SUPPORT_EVENT } from "@/admin/components/layout/frame-events";
import { supportNeedsAttention, useSupportState, type SupportState } from "@/admin/lib/support-state";

/** Opens the support panel, optionally on one conversation. */
export function openSupport(threadId?: number | null): void {
  window.dispatchEvent(new CustomEvent<{ threadId?: number | null }>(OPEN_SUPPORT_EVENT, { detail: { threadId } }));
}

function dotTone(state: SupportState | null): "critical" | "warning" | "reply" | null {
  if (!state || !supportNeedsAttention(state)) return null;
  if (state.issues.some((issue) => issue.severity === "critical")) return "critical";
  return state.unseen_reply ? "reply" : "warning";
}

/**
 * "Supporto" in the top bar. It keeps the support state fresh (one light poll
 * for the whole app) and carries a dot when something on the site needs the
 * owner, or a person has answered. `open` is the side panel's state, kept by
 * the shell: while it is open a click closes it.
 */
export function SupportButton({ open, onClose }: { open?: boolean; onClose?: () => void }) {
  const { t, isAdmin } = useApp();
  // The help chat is the site owner's: the Team di supporto has no button (S076).
  const state = useSupportState({ poll: true, enabled: isAdmin });
  if (!isAdmin) return null;
  const tone = dotTone(state);
  return (
    <button type="button" className="ar-find ar-support-btn" onClick={() => (open && onClose ? onClose() : openSupport())} aria-expanded={open}
      aria-label={t(open ? "support.title" : tone ? "support.openAttention" : "support.open")} title={t(open ? "support.title" : "support.open")}
      data-attention={tone || undefined}>
      <span className="ar-support-btn-icon">
        <LifeBuoy aria-hidden="true" />
        {tone && <span className="ar-support-dot" data-tone={tone} aria-hidden="true" />}
      </span>
      <span className="ar-find-label">{t("support.title")}</span>
    </button>
  );
}

/** The bell's row for an operator's reply not read yet; null when there is none. */
export function SupportReplyRow({ onOpen }: { onOpen: () => void }) {
  const { t, isAdmin } = useApp();
  const reply = useSupportState({ enabled: isAdmin })?.unseen_reply;
  if (!reply) return null;
  return (
    <button type="button" className="flex items-start gap-2.5 px-3 py-2.5 transition-colors cursor-pointer hover:bg-muted/60 w-full text-left bg-muted/40"
      data-support-reply onClick={() => { onOpen(); openSupport(reply.thread_id); }}>
      <div className="mt-0.5 shrink-0 text-primary"><LifeBuoy className="size-4" aria-hidden="true" /></div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-foreground">{t("support.bellReply")}</span>
          <span className="size-1.5 rounded-full bg-primary shrink-0" />
        </div>
        <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
          {reply.name ? t("support.bellReplyFrom").replace("{name}", reply.name) : t("support.bellReplyText")}
        </p>
      </div>
    </button>
  );
}

/** How many unread things the support adds to the bell's count. */
export function useSupportReplyCount(): number {
  const { isAdmin } = useApp();
  return useSupportState({ enabled: isAdmin })?.unseen_reply ? 1 : 0;
}
