import { useEffect, useRef, useState } from "react";
import { CalendarDays, CreditCard, FileText, MessageCircle, RefreshCw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import type { SupportActionId } from "@/admin/lib/support-state";
import { CardHead } from "@/components/generative-ui/card-head";
import { ChatWorking } from "@/components/chat/presentation";
import { DrawnCheck } from "@/lib/card-motion";

/**
 * What an action card needs from the app to really do its action. The panel's
 * container wires it to the content sync and the router; nothing here is done
 * by the model: the card only names an action the server allowed, and the
 * owner's click sends the dashboard's own authenticated request.
 */
export interface SupportActionRunner {
  /** Actions that can be offered now (the server's list, minus what this user may not do). */
  allowed: readonly SupportActionId[];
  /** The content sync as the dashboard follows it. */
  sync: { status: "idle" | "pending" | "running" | "completed" | "failed"; done: number | null; total: number | null };
  startSync: () => void;
  /**
   * Open the action's settings page beside the panel. False: it could not be opened;
   * "stay": the owner kept the unsaved changes of the page they are on.
   */
  open: (action: Exclude<SupportActionId, "resync">) => boolean | "stay";
}

const ICONS: Record<SupportActionId, LucideIcon> = {
  resync: RefreshCw, open_plan: CreditCard, open_calendar: CalendarDays, open_widget: MessageCircle, open_content: FileText,
};

type Phase = "idle" | "working" | "done" | "failed" | "dismissed";

/** The receipt line of the visitor widget ("Riga con spunta"). */
function Receipt({ children }: { children: React.ReactNode }) {
  return (
    <p className="ar-receipt" role="status">
      <span className="ar-receipt-check" aria-hidden="true"><DrawnCheck /></span>
      <span><b>{children}</b></span>
    </p>
  );
}

/**
 * One action the owner can take with a click: the question, then the progress,
 * then a receipt (or the failure with a second try and the way to a person).
 * Nothing runs before the click.
 */
export function SupportActionCard({ action, runner, onAskTeam, onConfirm }: {
  action: SupportActionId; runner: SupportActionRunner; onAskTeam?: (message: string) => void;
  /** The owner said yes (before the action starts). */
  onConfirm?: () => void;
}) {
  const { t } = useApp();
  const [phase, setPhase] = useState<Phase>("idle");
  const { status, done, total } = runner.sync;
  // The sync hook returns to "idle" a few seconds after it ends: the card keeps
  // its own outcome, and only follows a run it started itself.
  const sawActive = useRef(false);
  useEffect(() => {
    if (action !== "resync" || phase !== "working") return;
    if (status === "pending" || status === "running") sawActive.current = true;
    // An end only counts after this card's run was seen under way: the status
    // can still be the previous run's "failed" when the owner tries again.
    else if (!sawActive.current) return;
    else setPhase(status === "failed" ? "failed" : "done");
  }, [action, phase, status]);

  if (phase === "dismissed") return null;
  const copy = (key: string) => t(`support.action.${key}`);
  if (phase === "done") {
    if (action !== "resync") return <Receipt>{copy("opened")}</Receipt>;
    return <Receipt>{total ? interpolate(copy("donePages"), { n: total }) : copy("done")}</Receipt>;
  }

  const busy = action === "resync" && (status === "pending" || status === "running");
  const offered = runner.allowed.includes(action);
  const confirm = () => {
    onConfirm?.();
    if (action === "resync") {
      sawActive.current = false;
      setPhase("working");
      runner.startSync();
    } else {
      const went = runner.open(action);
      // Nothing opened and nothing failed: the card stays offered.
      setPhase(went === "stay" ? "idle" : went ? "done" : "failed");
    }
  };

  if (phase === "working") {
    return (
      <div className="ar-card ar-support-action" data-phase="working">
        <CardHead icon={ICONS[action]} title={copy("resync.working")} />
        <ChatWorking>
          <span>{status === "running" ? copy("running") : copy("starting")}</span>
          {status === "running" && total ? <span className="ar-support-progress">{interpolate(copy("progress"), { done: done ?? 0, total })}</span> : null}
        </ChatWorking>
      </div>
    );
  }
  if (phase === "failed") {
    const link = action !== "resync";
    const askMessage = link
      ? interpolate(copy("askTeamOpenMessage"), { button: copy(`${action}.confirm`) }) : copy("askTeamMessage");
    return (
      <div className="ar-card ar-support-action" data-phase="failed" role="alert">
        <CardHead icon={ICONS[action]} title={copy(link ? "openFailed" : "failed")} sub={copy("failedSub")} />
        <div className="ar-btn-row">
          <button type="button" className="ar-btn ar-btn--primary" onClick={confirm} disabled={busy}>{copy("retry")}</button>
          {onAskTeam && <button type="button" className="ar-btn ar-btn--secondary" onClick={() => onAskTeam(askMessage)}>{copy("askTeam")}</button>}
        </div>
      </div>
    );
  }
  return (
    <div className="ar-card ar-support-action" data-phase="idle">
      <CardHead icon={ICONS[action]} title={t(`support.action.${action}.title`)} sub={t(`support.action.${action}.sub`)} />
      <div className="ar-btn-row">
        <button type="button" className="ar-btn ar-btn--primary" onClick={confirm} disabled={!offered || busy}>{t(`support.action.${action}.confirm`)}</button>
        <button type="button" className="ar-btn ar-btn--secondary" onClick={() => setPhase("dismissed")}>{copy("notNow")}</button>
      </div>
    </div>
  );
}
