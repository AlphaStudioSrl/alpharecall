/**
 * Lengths the widget editor, the WordPress save and the visitor widget agree
 * on (card caa2u6e305z0). PHP mirrors them in AlphaRecall_Settings::WIDGET_TITLE_MAX,
 * WELCOME_MESSAGE_MAX, HEADER_TITLE_MAX and LAUNCHER_LABEL_MAX: keep the three
 * in step.
 */

/** The welcome title: longer ones pushed the title up under the widget header. */
export const WIDGET_TITLE_MAX = 80;

/** The welcome text under the title: about five lines in a 420px panel. */
export const WELCOME_MESSAGE_MAX = 300;

/**
 * Aspetto > Intestazione > Titolo nell'intestazione (chat_config.headerTitle): one
 * line of the header next to the avatar; the widget cuts what does not fit
 * with an ellipsis (card 3xsmdn92aj09). AlphaRecall_Settings::HEADER_TITLE_MAX.
 */
export const HEADER_TITLE_MAX = 60;

/** Pulsante > Testo del pulsante chat (chat_config.launcherLabel): one line on the launcher. AlphaRecall_Settings::LAUNCHER_LABEL_MAX. */
export const LAUNCHER_LABEL_MAX = 40;

/**
 * A message typed in the visitor widget or in Assistente > Prova (card
 * fgcgu1tr9ee0). Both composers stop at this length and show a counter near
 * it. The API has no per-message limit of its own (WorkflowInvokeRequest.input
 * is a free dict, extract_user_text returns it whole); the only server bound is
 * the WordPress proxy's 256 KB request body (AlphaRecall_Chat::PUBLIC_MAX_BODY_BYTES),
 * far above this. Counted in UTF-16 units, as the browser's maxlength counts.
 */
export const CHAT_MESSAGE_MAX = 2000;

/** The counter of a message composer shows from this share of the limit (1600 of 2000). */
export const MESSAGE_COUNTER_FROM = 0.8;

/** Whether the composer shows "n/max". */
export function showsMessageCounter(length: number, max: number = CHAT_MESSAGE_MAX): boolean {
  return length >= Math.ceil(max * MESSAGE_COUNTER_FROM);
}

/**
 * Whether pasting `pasted` over the selection [start, end) of `value` goes past
 * `max`, so the browser's maxlength silently drops the end of it.
 */
export function pasteIsCut(value: string, pasted: string, start: number, end: number, max: number = CHAT_MESSAGE_MAX): boolean {
  const selected = Math.max(0, Math.min(end, value.length) - Math.min(start, value.length));
  return value.length - selected + pasted.length > max;
}

/** Characters as PHP's mb_strlen counts them (code points, not UTF-16 units). */
export function textLength(text: string): number {
  return Array.from(text).length;
}

/**
 * `text` cut to `max` characters for display. A value saved before the limit
 * existed ends on a word with an ellipsis instead of mid-word.
 */
export function clampText(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const head = chars.slice(0, max - 1).join("");
  const space = head.search(/\s\S*$/);
  return `${(space > max * 0.6 ? head.slice(0, space) : head).trimEnd()}…`;
}

/** The greeting line above the welcome title; same cap as AlphaRecall_Settings::WELCOME_INTRO_MAX. */
export const WELCOME_INTRO_MAX = 60;

/**
 * The line above the welcome title. The owner's own text when there is one
 * ("{name}" becomes the assistant's name, an empty text shows no line),
 * otherwise "Ciao, sono Luca." or the plain greeting when there is no name.
 */
export function welcomeIntroLine(custom: unknown, name: string, strings: { welcomeIntro: string; greeting: string }): string {
  if (typeof custom === "string") {
    return custom.replace("{name}", name).replace(/\s+/g, " ").trim();
  }
  return name ? strings.welcomeIntro.replace("{name}", name) : strings.greeting;
}

/** The title a new site is saved with (class-ar-settings.php): not a choice of the owner's. */
const SAVED_DEFAULT_TITLE = "Come possiamo aiutarti?";
const OPENING_GREETING = /^(?:ciao|salve|buongiorno|benvenut[oaie]|hello|hi|welcome)\s*[!,.]\s*/i;

/**
 * The welcome's bubbles. A greeting generated from the site's content (`welcomeGenerated`, set by class-ar-chat.php)
 * already says hello and offers help: it takes the place of the stock title, and after the
 * introduction it does not say hello again. What the owner wrote shows as written.
 */
export function welcomeLines(
  config: { welcomeIntro?: unknown; widgetTitle?: string; welcomeMessage?: string; welcomeGenerated?: boolean },
  name: string,
  strings: { welcomeIntro: string; greeting: string; welcomeHelp: string },
): { intro?: string; title?: string; subtitle?: string } {
  const intro = welcomeIntroLine(config.welcomeIntro, name, strings) || undefined;
  const message = config.welcomeMessage || undefined;
  const title = config.widgetTitle || strings.welcomeHelp;
  const ownTitle = title !== strings.welcomeHelp && title !== SAVED_DEFAULT_TITLE;
  if (!config.welcomeGenerated || !message || ownTitle) return { intro, title, subtitle: message };
  const rest = intro ? message.replace(OPENING_GREETING, "") : message;
  return { intro, subtitle: rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : message };
}

/**
 * Assistente > Ruolo and a Personalizzato tone (owner, 2026-12-11): the fields stop here and show n/max. Keep in step
 * with PERSONA_ROLE_MAX / PERSONA_TONE_MAX in app/main.py, which cut anything longer (it was 160 and 40, silently).
 */
export const ROLE_MAX = 500;
export const CUSTOM_TONE_MAX = 120;
