import { NavLink } from "@/admin/lib/nav-context";
import { Status } from "@/admin/components/shared/kit";

/**
 * Oggi: who sees the chat, in Personalizzazione's words (widget-visibility-controls.tsx), with a
 * link there (owner's pick 10). The switch lives only in Personalizzazione.
 */
export function ChatVisibilityLine({ t, chat }: { t: (key: string) => string; chat: Record<string, unknown> | undefined }) {
  const demo = String(chat?.displayMode ?? "production") === "demo";
  return (
    <div className="ar-today-usage">
      <div className="ar-today-usage-row">
        <span>
          <Status tone={demo ? "warn" : "accent"}>{t(demo ? "widget.stateTest" : "widget.statePublic")}</Status>
        </span>
        <NavLink to="widget/widget" className="ar-today-usage-link">{t("nav.sections.widget")}</NavLink>
      </div>
    </div>
  );
}
