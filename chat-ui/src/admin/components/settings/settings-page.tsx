import { ChatCustomizer } from "./chat-customizer";
import { AccessSection, TeamSection } from "./team-section";
import { AdvancedSection } from "./advanced-section";
import { IntegrationsSection } from "./integrations-section";
import { GdprSettingsSection } from "./gdpr-settings-section";
import { NotificationsSection } from "./notifications-section";
import { MessagesSettingsSection } from "./messages-settings";
import { SettingsContactFooter } from "./contact-social-section";
import { SaveNoteScope } from "@/admin/lib/save-note";
import "./impostazioni.css";

/**
 * The old Impostazioni tabs, one per leaf of the new IA (lib/nav.ts):
 *   widget        -> Widget
 *   team          -> Impostazioni > Team (the handoff, routing)
 *   access        -> Impostazioni > Accessi (the Team di supporto, older access rules, operator profiles)
 *   messages      -> Impostazioni > Messaggi (saved replies, tags, the satisfaction question)
 *   notifications -> Impostazioni > Notifiche e avvisi
 *   privacy       -> Impostazioni > Privacy e dati
 *   integrations  -> Integrazioni e canali
 *   advanced      -> Impostazioni > Avanzate
 *
 * The Impostazioni pages save every change at once and say "Salvato" in their head
 * (lib/save-note.tsx, owner pick 15); Personalizzazione keeps its own save bar.
 */
export type SettingsViewKey = "widget" | "team" | "access" | "messages" | "notifications" | "privacy" | "advanced" | "integrations";

export function SettingsView({ view }: { view: SettingsViewKey }) {
  switch (view) {
    case "widget":
      // Widget appearance: single editor with live preview.
      return <ChatCustomizer />;

    case "team":
      // What happens when a visitor asks for a person, and the Business routing.
      return (
        <SaveNoteScope>
          <div className="ars-page ark-split">
            <TeamSection />
          </div>
        </SaveNoteScope>
      );

    case "access":
      // The Team di supporto (the one "Supporto AlphaRecall" role), older access rules and the
      // operator profiles visitors see in the chat.
      return (
        <SaveNoteScope>
          <div className="ars-page ark-split">
            <AccessSection />
          </div>
        </SaveNoteScope>
      );

    case "messages":
      return <SaveNoteScope><MessagesSettingsSection /></SaveNoteScope>;

    case "notifications":
      return <SaveNoteScope><NotificationsSection /></SaveNoteScope>;

    case "privacy":
      return <SaveNoteScope><GdprSettingsSection /></SaveNoteScope>;

    case "integrations":
      // Where the team is told (Telegram, Slack) and the services the assistant works with.
      return <IntegrationsSection />;

    case "advanced":
      // Guides and the danger zone, then AlphaRecall's official channels as a quiet footer.
      return <AdvancedSection footer={<SettingsContactFooter />} />;
  }
}
