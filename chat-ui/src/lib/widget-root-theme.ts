import { brandHeaderColors, brandTextColors, contrastColor, solidColors } from "@/lib/brand-color";

/**
 * The tenant colors and sizes on the widget root (#alpharecall-chat-root).
 * No React: the launcher (src/launcher) paints the root before the app loads
 * and the app repaints it with the same values, so nothing shifts at the swap.
 */

export const hexToHsl = (hex: string) => {
  const clean = hex.replace("#", "");
  if (![3, 6].includes(clean.length)) return "";
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }
  const hRound = Math.round(h);
  const sRound = Math.round(s * 100);
  const lRound = Math.round(l * 100);
  return `${hRound} ${sRound}% ${lRound}%`;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyWidgetRootTheme(root: HTMLElement, config: Record<string, any>, resolvedTheme: string) {
  root.setAttribute("data-theme", resolvedTheme);
  const primary = String(config.primaryColor || "#10a37f");
  const accent = String(config.accentColor || primary);
  const primaryHsl = hexToHsl(primary);
  const accentHsl = hexToHsl(accent);
  if (primaryHsl) {
    root.style.setProperty("--primary", primaryHsl);
    root.style.setProperty("--primary-foreground", hexToHsl(contrastColor(primary)));
    root.style.setProperty("--ring", "0 0% 48%");
  }
  if (accentHsl) {
    root.style.setProperty("--accent", accentHsl);
  }
  // The tenant color of the Concierge design: user bubbles, primary buttons,
  // the assistant's initial. Its ink is picked for contrast, never assumed.
  root.style.setProperty("--ar-tenant", primary);
  root.style.setProperty("--ar-on-tenant", contrastColor(primary));
  root.style.setProperty("--accent-color", accent);
  root.style.setProperty("--accent-foreground", hexToHsl(contrastColor(accent)));
  root.style.setProperty("--ar-on-accent", contrastColor(accent));
  // Solid fills (user bubble, send, primary buttons): white text whenever a
  // slightly deeper shade of the tenant color allows it.
  const solid = solidColors(primary);
  root.style.setProperty("--ar-solid", solid.fill);
  root.style.setProperty("--ar-on-solid", solid.ink);
  const sendSolid = solidColors(accent);
  root.style.setProperty("--ar-send-solid", sendSolid.fill);
  root.style.setProperty("--ar-on-send-solid", sendSolid.ink);
  const brandText = brandTextColors(primary);
  root.style.setProperty("--ar-brand-text", brandText.light);
  root.style.setProperty("--ar-brand-text-dark", brandText.dark);
  // Branded header: honor the configured title color and guarantee both
  // gradient stops clear WCAG AA against it (cards rjvide6yfrwt, 1d1k60cjaawb).
  const header = brandHeaderColors(primary, String(config.titleColor || "") || undefined);
  root.style.setProperty("--ar-on-brand", header.onBrand);
  root.style.setProperty("--ar-grad-start", header.gradStart);
  root.style.setProperty("--ar-grad-end", header.gradEnd);
  // Pulse animation color derived from button/primary color
  const btnColor = String(config.buttonColor || primary);
  root.style.setProperty("--ar-pulse-color", `${btnColor}80`);
  root.style.setProperty("--ar-font-scale", String(config.fontScale || 1));
  root.style.setProperty("--radius", `${Number(config.radius || 18)}px`);
  if (config.fontScale) {
    root.style.fontSize = `${Number(config.fontScale) * 100}%`;
  }
}
