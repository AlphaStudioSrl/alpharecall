import { useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { useSettings } from "@/admin/hooks/use-settings";
import { useCheckedField } from "@/admin/hooks/use-checked-field";
import { isWebUrl } from "@/admin/lib/validate";
import { apiFetch, saveErrorText } from "@/admin/lib/api";
import { interpolate, named } from "@/admin/lib/i18n";
import { assistantName } from "@/admin/components/assistant/shared";
import { useNavigate } from "@/admin/lib/nav-context";
import { getConfig } from "@/admin/lib/config";
import { useSaveNote, SaveNote } from "@/admin/lib/save-note";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertCircle } from "@/components/icons";
import { PageHead, Group, Row, Toggle, SelectPill } from "@/admin/components/shared/kit";
import { PrivacyPolicyTextGroup } from "./privacy-policy-text";
import "./impostazioni.css";

/* ------------------------------------------------------------------ */
/*  GdprSettingsSection                                                */
/* ------------------------------------------------------------------ */

const RETENTION_FIELDS = [
  { key: "retention_chat_messages_days", labelKey: "settings.gdpr.retentionChatMessages" },
  { key: "retention_analytics_events_days", labelKey: "settings.gdpr.retentionAnalyticsEvents" },
  { key: "retention_contact_submissions_days", labelKey: "settings.gdpr.retentionContactSubmissions" },
  { key: "retention_email_leads_days", labelKey: "settings.gdpr.retentionEmailLeads" },
  { key: "retention_appointments_days", labelKey: "settings.gdpr.retentionAppointments" },
  { key: "retention_feedbacks_days", labelKey: "settings.gdpr.retentionFeedbacks" },
  { key: "retention_event_registrations_days", labelKey: "settings.gdpr.retentionEventRegistrations" },
  // Files sent in chats (card 2y11k1s05mvp): kept 30 days unless changed; empty = no limit.
  { key: "retention_chat_attachments_days", labelKey: "settings.gdpr.retentionChatAttachments" },
] as const;

/** The API's default for an entry the settings never carried (the others have none). */
const RETENTION_DEFAULTS: Partial<Record<string, number>> = { retention_chat_attachments_days: 30 };

type RetentionKey = typeof RETENTION_FIELDS[number]["key"];

/**
 * Visitor conversations (messages and the files sent in them) are deleted after
 * 90 days at most, whatever is set here (app/conversation_retention.py): these two
 * fields accept 1 to that maximum, and empty means the maximum.
 */
export const CONVERSATION_RETENTION_DEFAULT_MAX = 90;
const CONVERSATION_KEYS: ReadonlySet<string> = new Set(["retention_chat_messages_days", "retention_chat_attachments_days"]);

export function retentionMaxFor(key: string, conversationMax: number = CONVERSATION_RETENTION_DEFAULT_MAX): number {
  return CONVERSATION_KEYS.has(key) ? conversationMax : 3650;
}

export function isValidRetentionDraftValue(raw: string, max: number = 3650): boolean {
  const trimmed = raw.trim();
  if (trimmed === "") return true;
  if (!/^\d+$/.test(trimmed)) return false;
  const value = Number(trimmed);
  return value >= 1 && value <= max;
}

export function buildRetentionPayload(
  draft: Partial<Record<RetentionKey, string>>
): Partial<Record<RetentionKey, number | null>> {
  const body: Partial<Record<RetentionKey, number | null>> = {};
  for (const { key } of RETENTION_FIELDS) {
    // An entry the draft never had is left as it is, never cleared.
    const raw = draft[key];
    if (raw === undefined) continue;
    const trimmed = raw.trim();
    body[key] = trimmed === "" ? null : Number(trimmed);
  }
  return body;
}

/** What the fields show: a conversation value stored before the cap reads as the cap, which is what the purge applies. */
export function retentionDraftFromSettings(
  tenant: Record<string, unknown>,
  conversationMax: number = CONVERSATION_RETENTION_DEFAULT_MAX,
): Record<RetentionKey, string> {
  const state = {} as Record<RetentionKey, string>;
  for (const { key } of RETENTION_FIELDS) {
    const v = tenant[key] === undefined ? RETENTION_DEFAULTS[key] : tenant[key];
    const over = CONVERSATION_KEYS.has(key) && Number(v) > conversationMax;
    state[key] = v == null ? "" : String(over ? conversationMax : v);
  }
  return state;
}

/** "365" → "12 mesi", "90" → "3 mesi", "45" → "45 giorni". */
function retentionSpan(t: (key: string) => string, days: number): string {
  if (days % 365 === 0) return interpolate(t(days === 365 ? "privacyPage.yearOne" : "privacyPage.years"), { n: days / 365 });
  if (days % 30 === 0) return interpolate(t(days === 30 ? "privacyPage.monthOne" : "privacyPage.months"), { n: days / 30 });
  return interpolate(t(days === 1 ? "privacyPage.dayOne" : "privacyPage.days"), { n: days });
}

/**
 * Privacy e dati: every privacy setting as rows, each group saying what is set now (layout B).
 * Everything saves at once: a switch when flipped, a field when it is left or on Enter (owner
 * pick 15); explanations sit behind the "?" (owner: "use tooltips for descriptions").
 */
export function GdprSettingsSection() {
  const { t, settings, updateSettings } = useApp();
  // A switch whose save failed goes back to the stored value (card o6zjpvqxb2zl).
  const { updateTenantDraft, commitTenantSettings } = useSettings({ revertOnFailure: true });
  const navigate = useNavigate();
  const note = useSaveNote();

  const tenant = (settings.tenant_settings || {}) as Record<string, unknown>;
  const chatbotName = String(tenant.chatbot_name || "").trim() || t("notifRules.assistant");
  const configuredName = assistantName(settings, "");

  // Privacy notice fields
  const privacyNoticeUrl = String(tenant.privacy_notice_url ?? "");
  const privacyPolicyVersion = String(tenant.privacy_policy_version ?? "");
  const autoRegisterWpUsers = tenant.auto_register_wp_users == null
    ? true
    : Boolean(tenant.auto_register_wp_users);
  const requireVisitorInfo = Boolean(tenant.require_visitor_info);
  const botShieldMode = tenant.bot_shield_mode === "off" || tenant.bot_shield_mode === "strict"
    ? tenant.bot_shield_mode
    : "standard";

  // Map provider
  // CARTO was replaced by the self-hosted Protomaps archive; the widget reads a
  // stored "carto" as "protomaps", so the select does too.
  const storedMapProvider = String(tenant.map_tile_provider ?? "protomaps");
  const mapTileProvider = storedMapProvider === "carto" ? "protomaps" : storedMapProvider;

  // The whole archive (app/data_export.py), for WordPress administrators only.
  const dataExportUrl = (() => { try { return getConfig()?.dataExportUrl || ""; } catch { return ""; } })();
  // The API says whether its purge applies the other entries (RETENTION_ENABLED, not in dry run);
  // chat messages and attachments are deleted either way. An older API says nothing: no warning.
  const retentionEnabled = tenant.retention_enabled !== false;
  const conversationMax = Number(tenant.conversation_retention_max_days) > 0
    ? Number(tenant.conversation_retention_max_days)
    : CONVERSATION_RETENTION_DEFAULT_MAX;
  const validFor = (key: RetentionKey, raw: string) => isValidRetentionDraftValue(raw, retentionMaxFor(key, conversationMax));

  // Only an http(s) page is saved: the widget links to it from the consent
  // card. Both fields save on Enter or when left, and keep the typed text
  // with the reason when the save fails; the group's state reads stored values.
  const notSaved = (error: unknown) => saveErrorText(error, t("advancedPage.notSaved"));
  const privacyUrl = useCheckedField(
    privacyNoticeUrl,
    (value) => (!value.trim() || isWebUrl(value) ? null : t("validation.webUrl")),
    (value) => commitTenantSettings({ privacy_notice_url: value || null }),
    notSaved,
  );
  const policyVersion = useCheckedField(
    privacyPolicyVersion,
    () => null,
    (value) => commitTenantSettings({ privacy_policy_version: value || null }),
    notSaved,
  );
  const saveOnEnter = (field: { save: () => Promise<boolean> }) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") void field.save();
  };

  // Retention inputs use local state: writes go to the dedicated /tenant-retention
  // endpoint (not through updateTenantDraft which strips these fields). Each field
  // saves on its own when it is left or on Enter.
  const [retentionDraft, setRetentionDraft] = useState<Record<RetentionKey, string>>(
    () => retentionDraftFromSettings(tenant, conversationMax)
  );
  const [savedRetention, setSavedRetention] = useState<Record<RetentionKey, string>>(
    () => retentionDraftFromSettings(tenant, conversationMax)
  );
  const [shownInvalid, setShownInvalid] = useState<Set<RetentionKey>>(() => new Set());
  // Text a number field cannot read ("30e"): its value arrives as "", which must not pass for an emptied field.
  const [unreadable, setUnreadable] = useState<Set<RetentionKey>>(() => new Set());
  const markUnreadable = (key: RetentionKey, on: boolean) => setUnreadable((prev) => {
    if (prev.has(key) === on) return prev;
    const next = new Set(prev);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  });
  const invalidRetentionKeys = RETENTION_FIELDS
    .filter(({ key }) => shownInvalid.has(key) && (unreadable.has(key) || !validFor(key, retentionDraft[key])))
    .map(({ key }) => key);
  const hasInvalidRetention = invalidRetentionKeys.length > 0;

  const saveRetentionField = async (key: RetentionKey, field: HTMLInputElement) => {
    const raw = retentionDraft[key];
    const bad = field.validity.badInput;
    markUnreadable(key, bad);
    if (bad || !validFor(key, raw)) {
      // The reason is under the fields (role="alert"); no toast, however many times. The focus is
      // not called back: this also runs when the field is left, and it could never be left.
      // The head says "Non salvato", never an earlier "Salvato".
      setShownInvalid((prev) => new Set(prev).add(key));
      note?.refuse(`retention:${key}`);
      return;
    }
    setShownInvalid((prev) => { const next = new Set(prev); next.delete(key); return next; });
    note?.clear(`retention:${key}`);
    if (raw.trim() === savedRetention[key].trim()) return;
    const body = buildRetentionPayload({ [key]: raw });
    const job = apiFetch<Record<string, unknown>>("/tenant-retention", { method: "PATCH", body: JSON.stringify(body) });
    try {
      const saved = await (note ? note.track(job) : job);
      const stored = retentionDraftFromSettings({ ...tenant, ...body, ...(saved || {}) }, conversationMax);
      setRetentionDraft((prev) => ({ ...prev, [key]: stored[key] }));
      setSavedRetention((prev) => ({ ...prev, [key]: stored[key] }));
      updateSettings({ tenant_settings: { ...settings.tenant_settings, ...body, ...(saved || {}) } });
      if (!note) toast.success(t("toast.settingsSaved"));
    } catch (e) {
      toast.error(saveErrorText(e, t("toast.settingsFailed")));
    }
  };

  // Empty means the platform maximum: chats are never kept without a limit.
  const chatDays = Math.min(Number(savedRetention.retention_chat_messages_days || conversationMax), conversationMax);


  const botOptions = [
    { value: "standard" as const, label: t("settings.botShieldStandard"), description: t("settings.botShieldStandardDescription") },
    { value: "strict" as const, label: t("settings.botShieldStrict"), description: t("settings.botShieldStrictDescription") },
    { value: "off" as const, label: t("settings.botShieldOff"), description: t("settings.botShieldOffDescription") },
  ];
  const botHelp = botOptions.map((option) => `${option.label}: ${option.description}`).join(" ");

  return (
    <div className="ars-page ark-split">
      <PageHead
        title={t("nav.leaves.impostazioni.privacy")}
        help={`${interpolate(t("privacyPage.subtitle"), { name: chatbotName })}. ${t("privacyPage.disclaimer")}.`}
        actions={<SaveNote />}
      />

      <Group label={t("privacyPage.consentGroup")}>
        {/* Set in Personalizzazione (owner 2026-12-13: one place); here only what is set, and the way there. */}
        <Row
          label={t("settings.consentModeTitle")}
          description={requireVisitorInfo ? t("settings.consentModePreChat") : t("settings.consentModeJitShort")}
          help={requireVisitorInfo ? t("settings.consentModePreChatDescription") : named(t, "settings.consentModeJitDescription", configuredName)}
        >
          <Button variant="secondary" size="sm" onClick={() => navigate("widget/widget", { intent: "ask-contact" })}>
            {t("settings.consentModeChange")}
          </Button>
        </Row>
        <Row label={t("settings.gdpr.privacyNoticeUrl")} help={t("settings.gdpr.privacyNoticeUrlHelp")} htmlFor="ar-privacy-url">
          <span className="ars-field ars-checked">
            <Input
              id="ar-privacy-url"
              type="url"
              {...privacyUrl.inputProps}
              onBlur={() => { privacyUrl.inputProps.onBlur(); void privacyUrl.save(); }}
              onKeyDown={saveOnEnter(privacyUrl)}
              placeholder={t("settings.gdpr.privacyNoticeUrlPlaceholder")}
            />
            {privacyUrl.visibleError && <span id={privacyUrl.errorId} className="ar-field-error" role="alert">{privacyUrl.visibleError}</span>}
          </span>
        </Row>
        <Row label={t("settings.gdpr.privacyPolicyVersion")} help={t("settings.gdpr.privacyPolicyVersionHelp")} htmlFor="ar-privacy-version">
          <span className="ars-checked ars-checked-sm">
            <Input
              id="ar-privacy-version"
              type="text"
              className="ars-field-sm"
              {...policyVersion.inputProps}
              onBlur={() => void policyVersion.save()}
              onKeyDown={saveOnEnter(policyVersion)}
              placeholder={t("settings.gdpr.privacyPolicyVersionPlaceholder")}
            />
            {policyVersion.visibleError && <span id={policyVersion.errorId} className="ar-field-error" role="alert">{policyVersion.visibleError}</span>}
          </span>
        </Row>
        <Row label={t("settings.gdpr.autoRegisterWpUsers")} help={t("settings.gdpr.autoRegisterWpUsersHelp")} htmlFor="ar-auto-register">
          <Toggle
            id="ar-auto-register"
            checked={autoRegisterWpUsers}
            onCheckedChange={(v) => updateTenantDraft({ auto_register_wp_users: v })}
          />
        </Row>
      </Group>

      <Group
        label={t("privacyPage.retentionGroup")}
        help={`${interpolate(t("settings.gdpr.retentionHelp"), { max: conversationMax })} ${t("settings.gdpr.retentionAttachmentsNote")}`}
      >
        {!retentionEnabled && (
          <div className="ars-alert ars-alert-warn" role="note">
            <AlertCircle aria-hidden="true" />
            <span>{t("settings.gdpr.retentionDisabledWarning")}</span>
          </div>
        )}
        {RETENTION_FIELDS.map(({ key, labelKey }) => {
          const invalid = invalidRetentionKeys.includes(key);
          const max = retentionMaxFor(key, conversationMax);
          const capped = max < 3650;
          const empty = !unreadable.has(key) && !retentionDraft[key].trim();
          return (
            <Row
              key={key}
              label={t(labelKey)}
              htmlFor={`ar-retention-${key}`}
              // Only an empty capped field needs words (the maximum); an uncapped one reads "Per sempre" in the box.
              description={empty && capped
                ? interpolate(t("settings.gdpr.retentionConversationEmpty"), { span: retentionSpan(t, max) })
                : undefined}
            >
              <span className="ars-days">
                <Input
                  id={`ar-retention-${key}`}
                  type="number"
                  min={1}
                  max={max}
                  className="ars-field-sm"
                  value={retentionDraft[key]}
                  onChange={(e) => {
                    const { value, validity } = e.target;
                    setRetentionDraft((prev) => ({ ...prev, [key]: value }));
                    markUnreadable(key, validity.badInput);
                  }}
                  onBlur={(e) => void saveRetentionField(key, e.currentTarget)}
                  onKeyDown={(e) => { if (e.key === "Enter") void saveRetentionField(key, e.currentTarget); }}
                  placeholder={capped ? String(max) : t("privacyPage.forever")}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? "retention-validation-error" : undefined}
                />
                {/* An empty field reads "Per sempre": no unit after it ("Per sempre giorni"). */}
                <span style={!empty || capped ? undefined : { visibility: "hidden" }} aria-hidden={!empty || capped ? undefined : true}>
                  {t(Number(retentionDraft[key]) === 1 ? "privacyPage.dayUnit" : "privacyPage.daysUnit")}
                </span>
              </span>
            </Row>
          );
        })}
        {hasInvalidRetention && (
          <p id="retention-validation-error" role="alert" className="ars-error">
            {invalidRetentionKeys.some((key) => retentionMaxFor(key, conversationMax) < 3650)
              ? interpolate(t("settings.gdpr.retentionConversationInvalid"), { max: conversationMax })
              : t("settings.gdpr.retentionInvalid")}
          </p>
        )}
      </Group>

      <PrivacyPolicyTextGroup days={chatDays > 0 ? chatDays : conversationMax} />

      <Group label={t("privacyPage.securityGroup")}>
        <Row label={t("settings.botShieldTitle")} help={botHelp}>
          <SelectPill
            aria-label={t("settings.botShieldTitle")}
            value={botShieldMode}
            onValueChange={(v) => updateTenantDraft({ bot_shield_mode: v })}
            options={botOptions.map(({ value, label }) => ({ value, label }))}
          />
        </Row>
        <Row label={t("settings.gdpr.mapTileProvider")} help={t("settings.gdpr.mapTileProviderHelp")}>
          <SelectPill
            aria-label={t("settings.gdpr.mapTileProvider")}
            value={mapTileProvider}
            onValueChange={(v) => updateTenantDraft({ map_tile_provider: v })}
            options={[
              { value: "protomaps", label: t("settings.gdpr.mapProviderProtomaps") },
              { value: "osm_selfhost", label: t("settings.gdpr.mapProviderOsmSelfhost") },
              { value: "none", label: t("settings.gdpr.mapProviderNone") },
            ]}
          />
        </Row>
      </Group>

      {dataExportUrl ? (
        <Group label={t("privacyPage.accountDataGroup")}>
          <Row label={t("privacyPage.exportAllTitle")} help={t("privacyPage.exportAllDesc")}>
            <Button variant="secondary" asChild>
              <a href={dataExportUrl} download>{t("privacyPage.exportAll")}</a>
            </Button>
          </Row>
        </Group>
      ) : null}

      <Group label={t("privacyPage.rightsGroup")}>
        <Row label={t("privacyPage.rightsTitle")} help={t("privacyPage.rightsDesc")}>
          <Button variant="secondary" onClick={() => navigate("inbox/persone")}>{t("privacyPage.open")}</Button>
        </Row>
      </Group>
    </div>
  );
}
