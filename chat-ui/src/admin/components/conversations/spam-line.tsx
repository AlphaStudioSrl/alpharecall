import { useApp } from "@/admin/app-context";
import { tf } from "./inbox-format";
import type { ChatThread } from "@/admin/hooks/use-conversations";

/** The shield's reasons the dashboard can name (app/spam_shield.SIGNALS), strongest first. */
const REASONS = ["campaign", "bot_browser", "contact_in_first", "foreign_script"] as const;

/** The string key of the one reason shown for a set-aside conversation. */
export function spamReason(thread: Pick<ChatThread, "spam_signals">): string {
  const signals = thread.spam_signals ?? [];
  const reason = REASONS.find((r) => signals.includes(r));
  return `inboxPage.spam.reasons.${reason ?? "none"}`;
}

/**
 * The head's second line of a conversation the spam shield (or the team) set aside: why, in one
 * sentence. Replaces the status, which says nothing here: no one on the team has to act.
 */
export function SpamLine({ thread }: { thread: ChatThread }) {
  const { t } = useApp();
  const pitch = thread.spam_label === "pitch";
  // "team": someone marked it from the menu (app/spam_turn.label_fields).
  const text = thread.spam_signals?.includes("team")
    ? t(pitch ? "inboxPage.spam.markedPitch" : "inboxPage.spam.markedSpam")
    : tf(t, pitch ? "inboxPage.spam.linePitch" : "inboxPage.spam.lineSpam", { reason: t(spamReason(thread)) });
  return (
    <span className="ar-thread-status" data-testid="spam-line" title={t("inboxPage.spam.note")}>
      <i className="ar-dot" data-tone="mute" aria-hidden="true" />
      {text}
    </span>
  );
}
