import * as React from "react";

/**
 * AI Act art. 50(1): visitors must know they are talking to an AI system. The
 * notice is always rendered in the chat footer, also while a person of the team
 * is replying (the earlier answers stay AI-generated), and nothing a site owner
 * or an agency can configure removes it:
 *
 * - the text falls back to the built-in wording when the injected string is blank;
 * - the widget lives in the host page's DOM, so the site's theme CSS could still
 *   hide it with !important. The properties that hide text are pinned as inline
 *   !important declarations, which win over any stylesheet, !important included.
 */
export const AI_DISCLOSURE_DEFAULT = "Stai parlando con un assistente virtuale basato su intelligenza artificiale";
export const AI_DISCLOSURE_HUMAN_DEFAULT = "Le risposte dell'assistente virtuale sono generate con intelligenza artificiale";

type Pinned = Record<string, string>;

const TEXT_PINS: Pinned = {
  visibility: "visible",
  opacity: "1",
  position: "static",
  transform: "none",
  "clip-path": "none",
  filter: "none",
  "max-height": "none",
  "max-width": "none",
  "text-indent": "0",
  "letter-spacing": "normal",
  "background-color": "transparent",
  "text-shadow": "none",
  "-webkit-text-fill-color": "currentcolor",
  "font-size": "max(11px, calc(11px * var(--ar-font-scale, 1)))",
  "line-height": "1.5",
  color: "var(--ar-ink-3, #6b6b6b)",
};

/** The notice's colour when the themed one would not show. */
const FALLBACK_INK = "#6b6b6b";

/** On the notice itself. */
const NOTICE_PINS: Pinned = {
  ...TEXT_PINS,
  display: "inline",
  margin: "0",
  padding: "0",
  border: "0",
  width: "auto",
  height: "auto",
  overflow: "visible",
};

/**
 * On the footer that holds it, plus `display` (block in the chat, none in the FAQ view). The footer is
 * one centred run of text with the links on the notice's last line, so it takes two lines on a phone
 * instead of three (card lopf494hu1c4: as flex items the notice filled whole lines and "Privacy"
 * always wrapped to a line of its own).
 */
export const LEGAL_FOOTER_PINS: Pinned = {
  ...TEXT_PINS,
  height: "auto",
  overflow: "visible",
  "white-space": "normal",
  // The stylesheet's own spacing: custom CSS may set padding and margin, which
  // could otherwise push the notice out of the panel. The side padding narrows on a tight footer.
  margin: "-2px 0 0",
  padding: "0 var(--ar-legal-inline, 16px) calc(12px + env(safe-area-inset-bottom))",
};

/** Lines of text in the footer, from its height: the line height is pinned and the links' padding does not count. */
export function footerLines(el: HTMLElement): number {
  const style = getComputedStyle(el);
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (!(lineHeight > 0)) return 0;
  const padding = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0);
  return Math.round((el.getBoundingClientRect().height - padding) / lineHeight);
}

/**
 * At most two lines: where the notice and the links need a third (a 320 px panel, a large font
 * scale) the footer is marked tight: the credit drops its "Powered by" (`.ar-chat-branding-prefix`)
 * and the side padding narrows (widget-design.css).
 * Measured again without the mark on every width change, when the web font arrives and when the
 * text changes (`content`), so a wider panel gets the whole credit back.
 */
function useTightFooter(ref: React.RefObject<HTMLElement | null>, active: boolean, content: string) {
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !active || typeof ResizeObserver === "undefined") return undefined;
    const fit = () => {
      el.removeAttribute("data-tight");
      if (footerLines(el) > 2) el.setAttribute("data-tight", "");
    };
    let width = -1;
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[entries.length - 1]?.contentRect.width ?? 0);
      if (next === width) return;
      width = next;
      fit();
    });
    observer.observe(el);
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => {
      live = false;
      observer.disconnect();
      el.removeAttribute("data-tight");
    };
  }, [ref, active, content]);
}

/** Alpha of a computed CSS colour ("rgba(0, 0, 0, 0)" -> 0); 1 when it cannot tell. */
function colorAlpha(value: string): number {
  if (value === "transparent") return 0;
  const m = value.match(/rgba?\(([^)]+)\)/);
  if (!m) return 1;
  const parts = m[1].split(/[ ,/]+/).filter(Boolean);
  return parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
}

/** Write the pins as inline !important declarations on every render that could have reset them. */
export function usePinnedStyle(ref: React.RefObject<HTMLElement | null>, pins: Pinned) {
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    for (const [prop, value] of Object.entries(pins)) el.style.setProperty(prop, value, "important");
  });
}

export function aiDisclosureText(
  strings: { aiDisclosure?: string; aiDisclosureHuman?: string },
  humanHandling: boolean,
): string {
  const injected = humanHandling ? strings.aiDisclosureHuman : strings.aiDisclosure;
  const fallback = humanHandling ? AI_DISCLOSURE_HUMAN_DEFAULT : AI_DISCLOSURE_DEFAULT;
  return (injected || "").trim() || fallback;
}

export function AiDisclosure({
  strings,
  humanHandling = false,
}: {
  strings: { aiDisclosure?: string; aiDisclosureHuman?: string };
  humanHandling?: boolean;
}) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const fallbackInk = React.useRef(false);
  usePinnedStyle(ref, NOTICE_PINS);
  // The pins just put the themed colour back: while it is unreadable, the fallback goes over it again.
  React.useLayoutEffect(() => {
    if (fallbackInk.current) ref.current?.style.setProperty("color", FALLBACK_INK, "important");
  });
  React.useLayoutEffect(() => {
    // The pinned colour reads --ar-ink-3, which the site's CSS could make transparent,
    // also later from a script: checked on mount and every few seconds while the notice is
    // on show (a hidden tab or the closed, inert panel costs the page no style read).
    const check = () => {
      const el = ref.current;
      if (!el) return;
      if (fallbackInk.current) el.style.setProperty("color", NOTICE_PINS.color, "important");
      fallbackInk.current = colorAlpha(getComputedStyle(el).color) < 0.5;
      if (fallbackInk.current) el.style.setProperty("color", FALLBACK_INK, "important");
    };
    check();
    const timer = window.setInterval(() => {
      if (!document.hidden && !ref.current?.closest("[inert]")) check();
    }, 3000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span ref={ref} className="ar-ai-disclosure" data-ai-disclosure="">
      {aiDisclosureText(strings, humanHandling)}
    </span>
  );
}

/** The chat footer: AI notice first, then whatever links the caller passes. */
export function LegalFooter({
  as = "footer",
  strings,
  humanHandling = false,
  hidden = false,
  children,
}: {
  as?: "footer" | "div";
  /** The FAQ view shows no chat, so no footer. */
  hidden?: boolean;
  strings: { aiDisclosure?: string; aiDisclosureHuman?: string };
  humanHandling?: boolean;
  children?: React.ReactNode;
}) {
  const ref = React.useRef<HTMLElement>(null);
  usePinnedStyle(ref, { ...LEGAL_FOOTER_PINS, display: hidden ? "none" : "block" });
  // The space before each later link is where a line may break; the links never wrap inside. The first link is
  // tied to the notice's last word by a no-break space, so "· Privacy" never sits alone on a line of its own: the
  // line breaks before that word instead (visual sweep 2026-12-17).
  const links = React.Children.toArray(children);
  useTightFooter(ref, !hidden, `${aiDisclosureText(strings, humanHandling)}|${links.length}`);
  const Tag = as as "footer";
  return (
    <Tag ref={ref} className="ar-chat-legal">
      <AiDisclosure strings={strings} humanHandling={humanHandling} />
      {links.map((link, i) => <React.Fragment key={i}>{i === 0 ? "\u00a0" : " "}{link}</React.Fragment>)}
    </Tag>
  );
}
