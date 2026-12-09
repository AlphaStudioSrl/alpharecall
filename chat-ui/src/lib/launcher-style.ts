/**
 * The chat button's shapes (Forma in Personalizzazione), shared by the page's launcher (no React,
 * src/launcher), the app (src/app.tsx) and the editor preview.
 *
 * The owner's pick of 2026-12-09: Si apre (the default), Volto, Volto e frase and Barra domanda.
 * The four older shapes (pill, circle, rounded-square, text-only) are read as the default, so a
 * site saved with one of them shows Si apre without a migration.
 */
import { avatarImageUrl, launcherImageUrl } from "@/lib/widget-image-urls";

export const LAUNCHER_STYLES = ["peek", "face", "face-line", "ask-bar"] as const;
export type LauncherStyle = (typeof LAUNCHER_STYLES)[number];
export const DEFAULT_LAUNCHER_STYLE: LauncherStyle = "peek";

export function launcherStyleOf(value: unknown): LauncherStyle {
  return (LAUNCHER_STYLES as readonly unknown[]).includes(value) ? (value as LauncherStyle) : DEFAULT_LAUNCHER_STYLE;
}

/** The button's height, which the popup panel sits above. */
export function launcherHeight(style: LauncherStyle): number {
  if (style === "ask-bar") return 54;
  if (style === "peek") return 58;
  return 60;
}

/** Only the photo shapes draw an image; the others always show the chat icon. */
export const launcherShowsFace = (style: LauncherStyle): boolean => style === "face" || style === "face-line";

/** The launcher's own label text field applies to these; Volto has no visible text, Barra domanda shows the composer's placeholder. */
export const launcherUsesLabel = (style: LauncherStyle): boolean => style === "peek" || style === "face-line";

type FaceConfig = Parameters<typeof launcherImageUrl>[0];

/** Volto's photo: the button image when one is set, else the assistant's avatar (never empty on a site with a tenant). */
export function launcherFaceUrl(config: FaceConfig, theme?: string): string {
  return launcherImageUrl(config, theme) || avatarImageUrl(config, theme);
}

type Texts = Partial<Record<"launcherPeek" | "launcherAskName" | "launcherAskUs" | "launcherReplyTime" | "launcherAskPlaceholder", string>>;
type TextConfig = { launcherLabel?: string; chatbotName?: string; inputPlaceholder?: string };

const FALLBACK = {
  launcherPeek: "Domande? Scrivici",
  launcherAskName: "Chiedi a {name}",
  launcherAskUs: "Chiedi a noi",
  launcherReplyTime: "Risponde in pochi secondi",
  launcherAskPlaceholder: "Fai una domanda...",
};

const pick = (strings: Texts, key: keyof typeof FALLBACK) => (typeof strings[key] === "string" && strings[key]) || FALLBACK[key];

/**
 * What the button says. `label` is the visible text (Si apre's label, Volto e frase's first line, Barra
 * domanda's placeholder), `sub` Volto e frase's second line, `aria` the accessible name.
 */
export function launcherTexts(style: LauncherStyle, config: TextConfig, strings: Texts): { label: string; sub: string; aria: string } {
  const own = String(config.launcherLabel || "").trim();
  const name = String(config.chatbotName || "").trim();
  if (style === "ask-bar") {
    const label = String(config.inputPlaceholder || "").trim() || pick(strings, "launcherAskPlaceholder");
    return { label, sub: "", aria: own || label };
  }
  if (style === "face-line" || style === "face") {
    const label = own || (name ? pick(strings, "launcherAskName").replace("{name}", name) : pick(strings, "launcherAskUs"));
    return { label: style === "face" ? "" : label, sub: style === "face" ? "" : pick(strings, "launcherReplyTime"), aria: label };
  }
  const label = own || pick(strings, "launcherPeek");
  return { label, sub: "", aria: label };
}

/** The composer's placeholder: Barra domanda keeps its own words once it has opened into the chat. */
export function composerPlaceholder(style: LauncherStyle, config: TextConfig, strings: Texts & { inputPlaceholder?: string }): string {
  const own = String(config.inputPlaceholder || "").trim();
  if (own) return own;
  return style === "ask-bar" ? pick(strings, "launcherAskPlaceholder") : strings.inputPlaceholder || "";
}

/** Si apre opens into its label this long after the button appears, once per page view, then closes again. */
export const PEEK_DELAY_MS = 3000;
export const PEEK_HOLD_MS = 4500;

/** The button's two icons (lucide's MessageSquare and ArrowUp), drawn the same way by the launcher and React. */
export const LAUNCHER_ICONS = {
  message: { className: "lucide lucide-message-square ar-launcher-icon", paths: ["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"] },
  send: { className: "lucide lucide-arrow-up", paths: ["m5 12 7-7 7 7", "M12 19V5"] },
} as const;
export type LauncherIconName = keyof typeof LAUNCHER_ICONS;
/** The parts of each shape, in order: what both renderers draw inside the button. */
export function launcherParts(style: LauncherStyle, hasFace: boolean): Array<"icon" | "face" | "dot" | "label" | "lines" | "send"> {
  if (style === "face") return [hasFace ? "face" : "icon", "dot"];
  if (style === "face-line") return [hasFace ? "face" : "icon", "dot", "lines"];
  if (style === "ask-bar") return ["label", "send"];
  return ["icon", "label"];
}
