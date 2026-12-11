/**
 * The four reply styles (tenant_settings.chatbot_tone), one set everywhere:
 * Come parla, the first-run setup and Prova. Each is a tone and an answer
 * length.
 */
export const REPLY_STYLES = ["concise", "friendly", "professional", "detailed"] as const;

export type ReplyStyle = (typeof REPLY_STYLES)[number];

/** Values saved before the four styles, read as the style that replaced them. */
const LEGACY: Record<string, ReplyStyle> = {
  creative: "friendly",
  casual: "friendly",
  informale: "friendly",
  amichevole: "friendly",
  formal: "professional",
  formale: "professional",
  professionale: "professional",
  conciso: "concise",
  dettagliato: "detailed",
};

export function isReplyStyle(value: unknown): value is ReplyStyle {
  return typeof value === "string" && (REPLY_STYLES as readonly string[]).includes(value);
}

/**
 * A saved tone as the style it stands for: a style (also an older or Italian
 * spelling of one, any case, padded) comes back as its stored value; anything
 * else (a custom description, the "custom" sentinel, "") comes back unchanged.
 */
export function normalizeReplyStyle(value: unknown): string {
  if (typeof value !== "string") return "";
  const key = value.trim().toLowerCase();
  if (isReplyStyle(key)) return key;
  return LEGACY[key] ?? value;
}
