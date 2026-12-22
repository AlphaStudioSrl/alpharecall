import { useApp } from "@/admin/app-context";
import { PageHead, Group } from "@/admin/components/shared/kit";
import { TeamChatAlerts } from "./team-chat-alerts";
import { WooCommerceRow } from "./woocommerce-row";
import { CalendlyRow } from "./calendly-row";
import { ZendeskRow } from "./zendesk-row";
import { ZapierRow } from "./zapier-row";
import { GoogleCalendarRow } from "./google-calendar-row";
import { handoffState } from "./team-handoff";
import { NavLink } from "@/admin/lib/nav-context";
import { interpolate } from "@/admin/lib/i18n";
import "./impostazioni.css";

/**
 * Integrazioni e canali (owner 2026-12-13: a section of their own in the top bar, not a group of Avanzate and
 * of Notifiche). Left: the channels the team is told on (Telegram, Slack). Right: the services the assistant
 * works with. Each row keeps its own state, dialog and dev fixture (`?alerts=`, `?gcal=`, `?calendly=`, `?zendesk=`, `?zapier=`).
 */
export function IntegrationsSection() {
  const { t, settings } = useApp();
  const tenant = (settings.tenant_settings || {}) as Record<string, unknown>;
  return (
    <div className="ars-page ars-integrations">
      <PageHead title={t("nav.leaves.integrazioni.integrazioni")} help={t("integrationsPage.subtitle")} />
      <div className="ars-cols">
        <div className="ars-col">
          <TeamChatAlerts />
          {/* The rest of a handoff (the tool, the address, the bell) is set in Impostazioni > Team (owner pick 9). */}
          <p className="ars-note ars-note-wrap" data-testid="integrations-handoff-line">
            {interpolate(t("teamHandoff.line"), { state: handoffState(t, tenant, "inline") })}.{" "}
            <NavLink to="impostazioni/team" className="ars-rule-link">{t("teamHandoff.openTeam")}</NavLink>
          </p>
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
