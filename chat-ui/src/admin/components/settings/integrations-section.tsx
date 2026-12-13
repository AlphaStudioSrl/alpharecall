import { useApp } from "@/admin/app-context";
import { PageHead, Group } from "@/admin/components/shared/kit";
import { TeamChatAlerts } from "./team-chat-alerts";
import { WooCommerceRow } from "./woocommerce-row";
import { CalendlyRow } from "./calendly-row";
import { ZendeskRow } from "./zendesk-row";
import { ZapierRow } from "./zapier-row";
import { GoogleCalendarRow } from "./google-calendar-row";
import "./impostazioni.css";

/**
 * Integrazioni e canali (owner 2026-12-13: a section of their own in the top bar, not a group of Avanzate and
 * of Notifiche). Left: the channels the team is told on (Telegram, Slack). Right: the services the assistant
 * works with. Each row keeps its own state, dialog and dev fixture (`?alerts=`, `?gcal=`, `?calendly=`, `?zendesk=`, `?zapier=`).
 */
export function IntegrationsSection() {
  const { t } = useApp();
  return (
    <div className="ars-page">
      <PageHead title={t("nav.leaves.integrazioni.integrazioni")} help={t("integrationsPage.subtitle")} />
      <div className="ars-cols">
        <div className="ars-col">
          <TeamChatAlerts />
        </div>
        <div className="ars-col">
          <Group label={t("advancedPage.integrationsGroup")}>
            <GoogleCalendarRow />
            <WooCommerceRow />
            <CalendlyRow />
            <ZendeskRow />
            <ZapierRow />
          </Group>
        </div>
      </div>
    </div>
  );
}
