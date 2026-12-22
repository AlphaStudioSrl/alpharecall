import { NavLink } from "@/admin/lib/nav-context";
import { Status } from "@/admin/components/shared/kit";

/**
 * Oggi: who sees the chat, in Personalizzazione's words (widget-visibility-controls.tsx), with a
 * link there (owner's pick 10). The switch lives only in Personalizzazione. With the chat off (trial
 * over, replies used up) nobody sees it, whatever Personalizzazione says.
 */
export function ChatVisibilityLine({ t, chat, off = false }: {
  t: (key: string) => string;
  chat: Record<string, unknown> | undefined;
  off?: boolean;
}) {
  const demo = String(chat?.displayMode ?? "production") === "demo";
  return (
    <div className="ar-today-usage">
      <div className="ar-today-usage-row">
        <span>
          {off
            ? <Status tone="red">{t("today.chatOffLine")}</Status>
            : <Status tone={demo ? "warn" : "accent"}>{t(demo ? "widget.stateTest" : "widget.statePublic")}</Status>}
        </span>
        <NavLink to="widget/widget" className="ar-today-usage-link">{t("nav.sections.widget")}</NavLink>
      </div>
    </div>
  );
}
