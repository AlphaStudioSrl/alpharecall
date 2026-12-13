/**
 * Impostazioni > Team, first group (owner's pick 9, 2026-12-13: "Call it 'team' not passaggio al
 * team but yes one page in settings like that"): what happens when a visitor asks for a person.
 * Where the conversation is sent (the e-mail and the webhook, here since they left Avanzate) and
 * the panel alert are set here; the tool's switch stays in Strumenti and the chat channels in
 * Integrazioni, so this group shows their state and the way there, never a second control.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useApp } from "@/admin/app-context";
import { useSettings } from "@/admin/hooks/use-settings";
import { useCheckedField } from "@/admin/hooks/use-checked-field";
import { apiFetch, saveErrorText } from "@/admin/lib/api";
import { interpolate } from "@/admin/lib/i18n";
import { isEmail, webhookUrlProblem } from "@/admin/lib/validate";
import { useNavigate } from "@/admin/lib/nav-context";
import { useSaveNote } from "@/admin/lib/save-note";
import { saveNotificationPreferences, useNotificationPreferences } from "@/admin/lib/notification-preferences";
import { Group, Row, Toggle } from "@/admin/components/shared/kit";
import "./impostazioni.css";

interface ChatChannels {
  available?: boolean;
  plan_allowed?: boolean;
  telegram?: { connected?: boolean; enabled?: boolean };
  slack?: { connected?: boolean; enabled?: boolean };
}

/** The line under "Avvisi su Telegram e Slack": what the team gets there now. */
function useChatAlertsLine(t: (key: string) => string): string | null {
  const [channels, setChannels] = useState<ChatChannels | null>(null);
  useEffect(() => {
    let alive = true;
    apiFetch<ChatChannels>("/staff-alerts")
      .then((state) => { if (alive && state && typeof state === "object") setChannels(state); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  if (!channels) return null;
  if (channels.available === false) return t("teamHandoff.chatAlertsSoon");
  if (channels.plan_allowed === false) return t("teamHandoff.chatAlertsPlan");
  const on = (["telegram", "slack"] as const)
    .filter((name) => channels[name]?.connected && channels[name]?.enabled)
    .map((name) => (name === "telegram" ? "Telegram" : "Slack"));
  if (on.length === 0) return t("teamHandoff.chatAlertsNone");
  const list = on.length === 2 ? interpolate(t("teamHandoff.and"), { a: on[0], b: on[1] }) : on[0];
  return interpolate(t("teamHandoff.chatAlertsOn"), { channels: list });
}

/** A text setting saved when it is left or on Enter; the reason stays under it when it cannot be. */
function SavedField({ id, label, help, type, placeholder, field }: {
  id: string;
  label: string;
  help: string;
  type: "email" | "url";
  placeholder: string;
  field: ReturnType<typeof useCheckedField>;
}) {
  return (
    <Row label={label} help={help} htmlFor={id}>
      <span className="ars-field ars-checked">
        <Input
          id={id}
          type={type}
          {...field.inputProps}
          onBlur={() => { field.inputProps.onBlur(); void field.save(); }}
          onKeyDown={(e) => { if (e.key === "Enter") void field.save(); }}
          placeholder={placeholder}
        />
        {field.visibleError && <span id={field.errorId} className="ar-field-error" role="alert">{field.visibleError}</span>}
      </span>
    </Row>
  );
}

/**
 * Where a handoff goes now, from the tenant settings: the group's state here, and (inline, lower
 * case) the line of Notifiche's rule that links here.
 */
export function handoffState(t: (key: string) => string, tenant: Record<string, unknown>, form: "state" | "inline" = "state"): string {
  const toolOn = ((tenant.enabled_tools || {}) as Record<string, boolean>).escalate !== false;
  const email = String(tenant.escalation_email ?? "").trim();
  const webhook = String(tenant.escalation_webhook ?? "").trim();
  const key = !toolOn ? "Off" : email ? "Email" : webhook ? "Webhook" : "Panel";
  return interpolate(t(form === "inline" ? `teamHandoff.inline${key}` : `teamHandoff.state${key}`), { email });
}

export function TeamHandoffGroup() {
  const { t, settings, markFirstStep } = useApp();
  const { commitTenantSettings } = useSettings({ revertOnFailure: true });
  const navigate = useNavigate();
  const note = useSaveNote();
  const preferences = useNotificationPreferences();
  const chatAlerts = useChatAlertsLine(t);
  // The first step "Scegli a chi arrivano gli avvisi" is done here, where the address is set.
  useEffect(() => markFirstStep?.("notifications"), [markFirstStep]);

  const tenant = (settings.tenant_settings || {}) as Record<string, unknown>;
  const toolOn = ((tenant.enabled_tools || {}) as Record<string, boolean>).escalate !== false;
  const escalationEmail = String(tenant.escalation_email ?? "");
  const escalationWebhook = String(tenant.escalation_webhook ?? "");
  const notSaved = (error: unknown) => saveErrorText(error, t("advancedPage.notSaved"));

  const email = useCheckedField(
    escalationEmail,
    (value) => (!value.trim() || isEmail(value) ? null : t("validation.email")),
    (value) => commitTenantSettings({ escalation_email: value }),
    notSaved,
  );
  const webhook = useCheckedField(
    escalationWebhook,
    (value) => {
      const problem = value.trim() ? webhookUrlProblem(value) : null;
      return problem === "private" ? t("validation.webhookPrivate") : problem ? t("validation.webhookFormat") : null;
    },
    (value) => commitTenantSettings({ escalation_webhook: value }),
    notSaved,
  );

  const setPanel = async (enabled: boolean) => {
    const job = saveNotificationPreferences({ escalation: enabled });
    try {
      await (note ? note.track(job) : job);
    } catch {
      toast.error(t("toast.settingsFailed"));
    }
  };

  const state = handoffState(t, tenant);

  return (
    <Group label={t("teamHandoff.group")} help={t("teamHandoff.help")} state={state}>
      <Row label={t("teamHandoff.tool")} help={t("teamHandoff.toolHelp")} description={t(toolOn ? "teamHandoff.toolOn" : "teamHandoff.toolOff")}>
        <Button variant="secondary" size="sm" onClick={() => navigate("assistente/strumenti")}>{t("teamHandoff.toolChange")}</Button>
      </Row>
      <SavedField
        id="ar-escalation-email"
        label={t("labels.escalationEmail")}
        help={t("advanced.helpEscalationEmail")}
        type="email"
        placeholder={t("placeholders.escalationEmail")}
        field={email}
      />
      <SavedField
        id="ar-escalation-webhook"
        label={t("labels.escalationWebhook")}
        help={t("advanced.helpEscalationWebhook")}
        type="url"
        placeholder="https://hooks.example.com/..."
        field={webhook}
      />
      <Row label={t("teamHandoff.panel")} help={t("teamHandoff.panelHelp")} htmlFor="ar-handoff-panel">
        <Toggle id="ar-handoff-panel" checked={preferences.escalation} onCheckedChange={(v) => void setPanel(v)} />
      </Row>
      <Row label={t("teamHandoff.chatAlerts")} help={t("teamHandoff.chatAlertsHelp")} description={chatAlerts ?? undefined}>
        <Button variant="secondary" size="sm" onClick={() => navigate("integrazioni/integrazioni")}>{t("teamHandoff.chatAlertsOpen")}</Button>
      </Row>
    </Group>
  );
}
