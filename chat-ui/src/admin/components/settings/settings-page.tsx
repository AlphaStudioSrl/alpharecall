import { ChatCustomizer } from "./chat-customizer";
import { TeamSection } from "./team-section";
import { AdvancedSection } from "./advanced-section";
import { IntegrationsSection } from "./integrations-section";
import { GdprSettingsSection } from "./gdpr-settings-section";
import { NotificationsSection } from "./notifications-section";
import { SettingsContactFooter } from "./contact-social-section";
import "./impostazioni.css";

/**
 * The old Impostazioni tabs, one per leaf of the new IA (lib/nav.ts):
 *   widget        -> Widget
 *   team          -> Impostazioni > Team e accessi
 *   notifications -> Impostazioni > Notifiche e avvisi
 *   privacy       -> Impostazioni > Privacy e dati
 *   integrations  -> Impostazioni > Integrazioni e canali
 *   advanced      -> Impostazioni > Avanzate
 */
export type SettingsViewKey = "widget" | "team" | "notifications" | "privacy" | "advanced" | "integrations";

export function SettingsView({ view }: { view: SettingsViewKey }) {
  switch (view) {
    case "widget":
      // Widget appearance: single editor with live preview.
      return <ChatCustomizer />;

    case "team":
      // The Team di supporto (the one "Supporto AlphaRecall" role, Business
      // plan) and the operator profiles. Only WordPress administrators manage
      // AlphaRecall: there is no per-user full access to hand out.
      return (
        <div className="ars-page">
          <TeamSection />
        </div>
      );

    case "notifications":
      return <NotificationsSection />;

    case "privacy":
      return <GdprSettingsSection />;

    case "integrations":
      // Where the team is told (Telegram, Slack) and the services the assistant works with.
      return <IntegrationsSection />;

    case "advanced":
      // Escalation, connections, guides and the danger zone, then
      // AlphaRecall's official channels as a quiet footer.
      return <AdvancedSection footer={<SettingsContactFooter />} />;
  }
}
