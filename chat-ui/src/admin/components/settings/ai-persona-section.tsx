import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { apiFetch, ApiRequestError, errorText } from "@/admin/lib/api";
import { NavLink } from "@/admin/lib/nav-context";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/admin/lib/datetime";
import { interpolate } from "@/admin/lib/i18n";
import { Group, SelectPill } from "@/admin/components/shared/kit";
import { SettingRow, StackRow } from "./widget-editor-rows";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import { assistantName } from "@/admin/components/assistant/shared";
import { Wand2, Loader2, MessageSquare, Check } from "@/components/icons";
import { clampText, CUSTOM_TONE_MAX, ROLE_MAX, textLength, WELCOME_MESSAGE_MAX } from "@/lib/widget-limits";
import { isReplyStyle, normalizeReplyStyle, REPLY_STYLES } from "@/admin/lib/reply-style";

/** Where the API cuts the assistant's name and the special instructions (PUT /tenants/{id}/settings). */
const NAME_MAX = 80;
const INSTRUCTIONS_MAX = 2000;

/** The four reply styles (tone and answer length), then Personalizzato. */
const PERSONALITY_PRESETS = REPLY_STYLES.map((tone) => ({ key: tone, tone }));

const LANGUAGES = [
  { value: "it", label: "Italiano" },
  { value: "en-US", label: "English" },
];

export interface PersonaFieldsProps {
  /** tenant_settings as the page shows them. */
  tenant: Record<string, unknown>;
  updateTenant: (patch: Record<string, unknown>) => void;
  /** chat_config edits (the welcome and the starter questions "Genera dal sito" proposes). */
  updateChat: (patch: Record<string, unknown>) => void;
  /** The picture field, first row of the identity group: the page owns it (chat_config.logoUrl). */
  avatarField?: React.ReactNode;
  /** Drawn between "Come parla" and the special instructions (the chat header's fields). */
  children?: React.ReactNode;
  /** Opens the test chat ("Prova"). */
  onTry?: () => void;
}

/**
 * Who the assistant is and how it talks: name, role, language, one of the
 * four named styles (or a tone of the owner's) and the special instructions.
 * Lives in Personalizzazione > Assistente, beside the live preview; every
 * field autosaves through the page's drafts.
 */
export function PersonaFields({ tenant, updateTenant: updateTenantDraft, updateChat: updateChatDraft, avatarField, children, onTry }: PersonaFieldsProps) {
  const { t, settings } = useApp();
  const identityId = useId();
  const toneTitleId = useId();

  const botName = String(tenant.chatbot_name ?? "AlphaRecall");
  const botRole = String(tenant.chatbot_role ?? tenant.bot_role ?? "");
  // An older or Italian spelling of a style shows as that style; the next pick saves the new value.
  const botTone = normalizeReplyStyle(String(tenant.chatbot_tone ?? "professional"));
  const responseLanguage = String(tenant.response_language ?? "it");
  const customPrompt = String(tenant.custom_prompt ?? "");
  const displayName = assistantName(settings, t("assistant.common.fallbackName"));

  // "custom" is the sentinel written when the Personalizzato preset is picked
  // without a specific tone yet: show an empty input (placeholder) for it, not
  // the literal word "custom".
  const [customTone, setCustomTone] = useState(
    PERSONALITY_PRESETS.some((p) => p.tone === botTone) || botTone === "custom" ? "" : botTone
  );
  // Personalizzato picked with no description yet: shown as chosen, but the
  // saved tone stays what it was until there is text (card 85rkorpufcuq).
  const [customOpen, setCustomOpen] = useState(false);
  // The tone in effect before this round of custom typing: emptying the field
  // goes back to it, so the last letter typed is never left as the tone.
  const toneBeforeCustom = useRef<string | null>(null);
  // The tone this form set last. A tone that is not it came from outside (Annulla in the save bar,
  // a reload): the field shows that one, not the text it had.
  const ownTone = useRef(botTone);
  const setTone = (tone: string) => {
    ownTone.current = normalizeReplyStyle(tone);
    updateTenantDraft({ chatbot_tone: tone });
  };
  useEffect(() => {
    if (botTone === ownTone.current) return;
    ownTone.current = botTone;
    toneBeforeCustom.current = null;
    setCustomOpen(false);
    setCustomTone(isReplyStyle(botTone) || botTone === "custom" ? "" : botTone);
  }, [botTone]);
  const customInputRef = useRef<HTMLInputElement>(null);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<React.ReactNode>(null);
  // The call also picks the tools again (Addestramento > Strumenti): said and confirmed first.
  const [generateAsk, setGenerateAsk] = useState<ConfirmRequest | null>(null);
  const askGenerate = () => setGenerateAsk({
    title: t("persona.generateFromWebsite"),
    description: t("persona.generateConfirmBody"),
    confirmLabel: t("persona.generateConfirm"),
    destructive: false,
    run: () => { void handleGeneratePersona(); },
  });

  const isCustomTone = customOpen || !PERSONALITY_PRESETS.some((p) => p.tone === botTone);
  // Tone radios: presets then "Personalizzato". Roving tabindex, arrows move and select.
  const toneRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const checkedTone = isCustomTone ? PERSONALITY_PRESETS.length : PERSONALITY_PRESETS.findIndex((p) => p.tone === botTone);
  const selectToneAt = (index: number) => {
    if (index === PERSONALITY_PRESETS.length) selectCustomTone();
    else handleToneSelect(PERSONALITY_PRESETS[index].tone);
  };
  const onToneKey = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = PERSONALITY_PRESETS.length + 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? (index + 1) % count
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (index - 1 + count) % count
      : e.key === "Home" ? 0
      : e.key === "End" ? count - 1
      : null;
    if (next === null) return;
    e.preventDefault();
    selectToneAt(next);
    toneRefs.current[next]?.focus();
  };

  // Provenance written by the API after it configured this assistant from the
  // site's content. Shown so an auto-generated persona reads as a deliberate
  // setup step rather than values that appeared from nowhere.
  const autoConfig = tenant.auto_config as { generated_at?: string } | null | undefined;
  const autoConfiguredLabel = formatDate(autoConfig?.generated_at) || null;

  async function handleGeneratePersona() {
    setGenerating(true);
    setGenerateError(null);
    try {
      const result = await apiFetch<{
        chatbot_name?: string;
        chatbot_role?: string;
        chatbot_tone?: string;
        welcome_message?: string;
        starter_questions?: string[];
        enabled_tools?: Record<string, boolean>;
      }>("/persona/generate", { method: "POST" });

      // Update tenant settings fields
      const tenantPatch: Record<string, unknown> = {};
      if (result.chatbot_name) tenantPatch.chatbot_name = result.chatbot_name;
      if (result.chatbot_role) {
        tenantPatch.chatbot_role = result.chatbot_role;
        tenantPatch.bot_role = result.chatbot_role;
      }
      if (result.chatbot_tone) {
        tenantPatch.chatbot_tone = result.chatbot_tone;
        ownTone.current = normalizeReplyStyle(result.chatbot_tone);
        setCustomOpen(false);
        toneBeforeCustom.current = null;
        if (isReplyStyle(normalizeReplyStyle(result.chatbot_tone))) {
          setCustomTone("");
        } else {
          setCustomTone(result.chatbot_tone);
        }
      }
      // The same call picks the tool set for this business. It is already
      // persisted server-side; mirroring it into the draft is what makes the
      // Tools section reflect it without a reload.
      if (result.enabled_tools && Object.keys(result.enabled_tools).length) {
        tenantPatch.enabled_tools = result.enabled_tools;
      }
      if (Object.keys(tenantPatch).length) updateTenantDraft(tenantPatch);

      // Update chat config fields
      const chatPatch: Record<string, unknown> = {};
      // The Widget editor's cap (AlphaRecall_Settings::WELCOME_MESSAGE_MAX); the save would cut it anyway.
      if (result.welcome_message) chatPatch.welcomeMessage = clampText(result.welcome_message, WELCOME_MESSAGE_MAX);
      if (Array.isArray(result.starter_questions) && result.starter_questions.length) {
        chatPatch.starterQuestions = result.starter_questions;
        chatPatch.starter_questions = result.starter_questions;
      }
      if (Object.keys(chatPatch).length) updateChatDraft(chatPatch);
      toast.success(t("toast.personaGenerated"));
    } catch (e) {
      // The API's only 400 here: no page of the site has been read yet.
      setGenerateError(e instanceof ApiRequestError && e.status === 400
        ? <>{t("persona.generateNoContent")} <NavLink to="assistente/contenuti" className="ars-link">{t("persona.generateOpenContent")}</NavLink></>
        : errorText(e, t("common.generationFailed")));
      toast.error(t("toast.personaFailed"));
    } finally {
      setGenerating(false);
    }
  }

  function handleToneSelect(tone: string) {
    // The custom description is kept: picking Personalizzato again restores it.
    setCustomOpen(false);
    toneBeforeCustom.current = null;
    setTone(tone);
  }

  /**
   * A description that is only a style's name ("Formale", the start of
   * "Formale ma caldo") would read back as that style and close the field
   * while it is typed: Personalizzato stays chosen.
   */
  const namesAStyle = (value: string) => isReplyStyle(normalizeReplyStyle(value.trim()));

  /** Personalizzato: saved only with a description, otherwise it waits for one. */
  function selectCustomTone() {
    if (customTone.trim()) {
      setCustomOpen(namesAStyle(customTone));
      if (toneBeforeCustom.current === null) toneBeforeCustom.current = botTone;
      if (customTone.trim() !== botTone) setTone(customTone.trim());
      return;
    }
    if (toneBeforeCustom.current === null) toneBeforeCustom.current = botTone;
    setCustomOpen(true);
    window.requestAnimationFrame(() => customInputRef.current?.focus());
  }

  function handleCustomTone(value: string) {
    setCustomTone(value);
    if (toneBeforeCustom.current === null) toneBeforeCustom.current = botTone;
    if (value.trim()) {
      setCustomOpen(namesAStyle(value));
      setTone(value.trim());
      return;
    }
    // Emptied: the tone from before the typing comes back (the hint says the
    // assistant keeps talking as before), instead of the first letter typed.
    setCustomOpen(true);
    const previous = toneBeforeCustom.current;
    if (previous && previous !== botTone) setTone(previous);
  }

  return (
    <>
      <Group label={t("persona.identityTitle")}>
        {avatarField}
        <StackRow label={t("persona.assistantName")} help={t("persona.assistantNameHint")} htmlFor="agent-name">
          <Input
            id="agent-name"
            value={botName}
            maxLength={NAME_MAX}
            onChange={(e) => updateTenantDraft({ chatbot_name: e.target.value })}
            placeholder={t("persona.assistantNamePlaceholder")}
          />
        </StackRow>
        <StackRow label={t("persona.roleDescription")} help={t("persona.roleDescriptionHint")} htmlFor="agent-role">
          <Textarea
            id="agent-role"
            rows={4}
            className="min-h-[96px] resize-y leading-relaxed"
            value={botRole}
            maxLength={ROLE_MAX}
            aria-describedby={`${identityId}-role-count`}
            onChange={(e) => updateTenantDraft({ chatbot_role: e.target.value, bot_role: e.target.value })}
            placeholder={t("persona.roleDescriptionPlaceholder")}
          />
          <small id={`${identityId}-role-count`} className="we-count">{textLength(botRole)}/{ROLE_MAX}</small>
        </StackRow>
        <SettingRow label={t("labels.responseLanguage")} help={interpolate(t("advanced.helpResponseLanguage"), { name: displayName })}>
          <SelectPill
            value={responseLanguage}
            onValueChange={(v) => updateTenantDraft({ response_language: v })}
            options={LANGUAGES}
            aria-label={t("labels.responseLanguage")}
          />
        </SettingRow>
        <SettingRow
          label={t("persona.generateFromWebsite")}
          help={t("assistant.carattere.generateHint")}
          description={generateError
            ? <span className="we-problem">{generateError}</span>
            : autoConfiguredLabel ? t("persona.autoGeneratedOn").replace("%s", autoConfiguredLabel) : undefined}
        >
          <ConfirmDialog request={generateAsk} onClose={() => setGenerateAsk(null)} t={t} />
          {/* aria-disabled, not disabled: the confirmation gives the focus back to this button once it has started. */}
          <Button
            variant="secondary"
            size="sm"
            className="aria-disabled:cursor-default aria-disabled:opacity-60"
            onClick={() => { if (!generating) askGenerate(); }}
            aria-disabled={generating || undefined}
          >
            {generating ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}
            {generating ? t("persona.generating") : t("persona.generate")}
          </Button>
        </SettingRow>
      </Group>

      {/* How it talks: one of the four styles, each with a line in its voice, or a tone of the owner's. */}
      <section className="ark-group">
        <div className="ark-group-head">
          <h2 id={toneTitleId} className="ark-section-title">{t("assistant.carattere.howItTalks")}</h2>
          {onTry && (
            <button type="button" className="we-group-link" onClick={onTry}>
              <MessageSquare aria-hidden="true" />
              {interpolate(t("assistant.carattere.try"), { name: displayName })}
            </button>
          )}
        </div>
        <div role="radiogroup" aria-labelledby={toneTitleId} className="ark-rows ark-on-fill we-styles">
          {PERSONALITY_PRESETS.map((preset, index) => {
            const on = botTone === preset.tone && !isCustomTone;
            return (
              <button
                key={preset.key}
                ref={(el) => { toneRefs.current[index] = el; }}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={index === checkedTone || (checkedTone < 0 && index === 0) ? 0 : -1}
                className="ark-row we-style"
                onClick={() => handleToneSelect(preset.tone)}
                onKeyDown={(e) => onToneKey(e, index)}
              >
                <span className="we-style-mark" aria-hidden="true">{on && <Check />}</span>
                <span className="we-style-text">
                  <b>{t(`persona.${preset.key}`)}</b>
                  <span className="we-style-desc">{t(`persona.${preset.key}Desc`)}</span>
                  {/* The example reply only under the chosen style: long text only on the item that is open. */}
                  {on && <span className="we-style-quote">"{t(`assistant.carattere.example.${preset.key}`)}"</span>}
                </span>
              </button>
            );
          })}
          <div className="ark-row we-style we-style-custom" data-on={isCustomTone || undefined}>
            <button
              ref={(el) => { toneRefs.current[PERSONALITY_PRESETS.length] = el; }}
              type="button"
              role="radio"
              aria-checked={isCustomTone}
              tabIndex={isCustomTone ? 0 : -1}
              className="we-style-pick"
              onClick={selectCustomTone}
              onKeyDown={(e) => onToneKey(e, PERSONALITY_PRESETS.length)}
            >
              <span className="we-style-mark" aria-hidden="true">{isCustomTone && <Check />}</span>
              <span className="we-style-text">
                <b>{t("labels.chatbotToneCustom")}</b>
                <span className="we-style-desc">{t("assistant.carattere.customToneDesc")}</span>
              </span>
            </button>
            {isCustomTone && (
              <div className="we-style-own">
                <Input
                  ref={customInputRef}
                  value={customTone}
                  onChange={(e) => handleCustomTone(e.target.value)}
                  maxLength={CUSTOM_TONE_MAX}
                  placeholder={t("assistant.carattere.customTonePlaceholder")}
                  aria-label={t("labels.chatbotToneCustomLabel")}
                  aria-describedby={`${!customTone.trim() ? `${identityId}-tone-hint ` : ""}${identityId}-tone-count`}
                />
                <small id={`${identityId}-tone-count`} className="we-count">{textLength(customTone)}/{CUSTOM_TONE_MAX}</small>
                {!customTone.trim() && (
                  <p id={`${identityId}-tone-hint`} className="we-style-hint" role="status">
                    {botTone === "custom"
                      ? t("assistant.carattere.customToneEmpty")
                      : interpolate(t("assistant.carattere.customToneRequired"), { name: displayName })}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {children}

      {/* Special instructions: last and quiet, most sites never need them. */}
      <Group label={t("persona.specialInstructions")} help={t("persona.specialInstructionsHint")}>
        <div className="ark-row we-row-stack">
          <Textarea
            id="agent-instructions"
            value={customPrompt}
            maxLength={INSTRUCTIONS_MAX}
            aria-describedby={`${identityId}-instructions-count`}
            onChange={(e) => updateTenantDraft({ custom_prompt: e.target.value })}
            placeholder={t("persona.specialInstructionsPlaceholder")}
            aria-label={t("persona.specialInstructions")}
            rows={3}
            className="min-h-[76px] resize-y leading-relaxed"
          />
          <small id={`${identityId}-instructions-count`} className="we-count">{textLength(customPrompt)}/{INSTRUCTIONS_MAX}</small>
        </div>
      </Group>
    </>
  );
}
