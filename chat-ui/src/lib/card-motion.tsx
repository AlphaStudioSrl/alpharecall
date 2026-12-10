/**
 * Motion for the chat cards, without a motion library: springs are CSS linear()
 * easings (defined once in widget-cards.css as --ar-spring-base / -pop / -size),
 * moves use the Web Animations API, and everything is skipped under
 * prefers-reduced-motion or the widget's "none" motion style.
 *
 * - NumberTicker: a value whose digits roll when it changes (read as one label).
 * - Glide: the pill that slides under the chosen option of a segmented control.
 * - useSharedLayout: an element that grows out of the one that just left with the same id.
 * - useAutoHeight: a box that springs to its new height when its content changes.
 * - DrawnCheck: a check mark that draws itself.
 */
import * as React from "react";

type Spring = "base" | "pop" | "size";
const FALLBACK_MS: Record<Spring, number> = { base: 408, pop: 608, size: 554 };

/** False under reduced motion, or inside a widget whose motion style is "none". */
export function motionAllowed(el?: Element | null): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  return !el?.closest?.('[data-motion="none"]');
}

/** The spring as an easing the browser can run, read from the card stylesheet. */
function springOf(el: Element, spring: Spring): { easing: string; duration: number } {
  const style = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
  const easing = style?.getPropertyValue(`--ar-spring-${spring}`).trim();
  const ms = parseFloat(style?.getPropertyValue(`--ar-spring-${spring}-ms`) || "");
  return { easing: easing || "cubic-bezier(0.2, 0.8, 0.2, 1)", duration: Number.isFinite(ms) && ms > 0 ? ms : FALLBACK_MS[spring] };
}

/** One spring animation (no fill: the element ends where its CSS puts it). */
export function springAnimate(el: Element, keyframes: Keyframe[], spring: Spring = "base", delay = 0): Animation | null {
  if (!motionAllowed(el) || typeof (el as HTMLElement).animate !== "function") return null;
  const { easing, duration } = springOf(el, spring);
  try {
    return (el as HTMLElement).animate(keyframes, { duration, easing, delay, fill: "backwards" });
  } catch {
    return null;
  }
}

/* ── Shared layout: the element that leaves leaves its box; the next one with the same id grows from it. ── */
const leftBoxes = new Map<string, { rect: DOMRect; at: number }>();

export function useSharedLayout<T extends HTMLElement>(id: string | null | undefined) {
  const ref = React.useRef<T>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !id) return undefined;
    const from = leftBoxes.get(id);
    leftBoxes.delete(id);
    if (from && performance.now() - from.at < 900) morph(el, from.rect);
    return () => {
      if (el.isConnected) leftBoxes.set(id, { rect: el.getBoundingClientRect(), at: performance.now() });
    };
  }, [id]);
  return ref;
}

function morph(el: HTMLElement, from: DOMRect) {
  const to = el.getBoundingClientRect();
  if (!to.width || !to.height || !from.width || !from.height) {
    springAnimate(el, [{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], "base");
    return;
  }
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  if (to.width >= from.width && to.height >= from.height) {
    // Growing: the new box is clipped to where the old one was, then opens up.
    const top = Math.max(0, from.top - to.top), left = Math.max(0, from.left - to.left);
    const right = Math.max(0, to.right - from.right), bottom = Math.max(0, to.bottom - from.bottom);
    springAnimate(el, [
      { clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round 14px)` },
      { clipPath: "inset(0px 0px 0px 0px round 14px)" },
    ], "size");
    return;
  }
  // Shrinking: slide from the old place, scaled no more than a little, fading in.
  const s = Math.min(1.12, Math.max(from.width / to.width, from.height / to.height));
  springAnimate(el, [
    { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.4, transformOrigin: "top left" },
    { transform: "none", opacity: 1, transformOrigin: "top left" },
  ], "base");
}

/* ── Height that springs: the outer box animates, the inner box is measured. ── */
export function useAutoHeight<T extends HTMLElement>() {
  const outer = React.useRef<T>(null);
  const inner = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const box = outer.current, content = inner.current;
    if (!box || !content || typeof ResizeObserver === "undefined") return undefined;
    let last = content.getBoundingClientRect().height;
    const ro = new ResizeObserver(() => {
      const next = content.getBoundingClientRect().height;
      if (Math.abs(next - last) > 1 && last > 0) {
        springAnimate(box, [{ height: `${last}px`, overflow: "hidden" }, { height: `${next}px`, overflow: "hidden" }], "size");
      }
      last = next;
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, []);
  return [outer, inner] as const;
}

/* ── Number ticker ── */

/**
 * `value` is already written ("1.450 €", "+12%"). Each digit keeps its real
 * character as text (so copying, find and screen readers read the value as is)
 * and draws a 0-9 strip over it in CSS that slides to the digit. Places are
 * matched from the right, so "999" -> "1.000" rolls each place.
 * `rollIn` rolls up from zero on first show (only when motion is allowed).
 */
export function NumberTicker({ value, rollIn = false, className }: { value: string; rollIn?: boolean; className?: string }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [ready, setReady] = React.useState(!rollIn);
  React.useEffect(() => {
    if (ready) return undefined;
    if (!motionAllowed(ref.current)) { setReady(true); return undefined; }
    let second = 0;
    const first = window.requestAnimationFrame(() => { second = window.requestAnimationFrame(() => setReady(true)); });
    return () => { window.cancelAnimationFrame(first); window.cancelAnimationFrame(second); };
  }, [ready]);
  const chars = [...value];
  const n = chars.length;
  let place = 0;
  return (
    <span ref={ref} className={`ar-num${className ? ` ${className}` : ""}`}>
      {chars.map((c, i) => {
        const fromRight = n - 1 - i;
        if (c < "0" || c > "9") return <React.Fragment key={`s${fromRight}`}>{c}</React.Fragment>;
        const style = { "--d": ready ? c : "0", "--i": String(place++) } as React.CSSProperties;
        return <span key={`d${fromRight}`} className="ar-num-dig" style={style}>{c}</span>;
      })}
    </span>
  );
}

/* ── Glide pill ── */

/**
 * Put `<Glide />` first inside a radiogroup / tablist that has the class
 * "ar-glide-host" (no :has(), so the launcher's stylesheet never picks the rule up): it slides under the child
 * with aria-checked, aria-selected or aria-current "true". The chosen child keeps
 * a clear background; the pill gives it a neutral raised fill (never a ring).
 */
export function Glide({ className }: { className?: string }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useLayoutEffect(() => {
    const pill = ref.current;
    const box = pill?.parentElement;
    if (!pill || !box) return undefined;
    let placed = false;
    const place = () => {
      const on = box.querySelector<HTMLElement>(':scope > [aria-checked="true"], :scope > [aria-selected="true"], :scope > [aria-current="true"]');
      if (!on || !on.offsetWidth) { pill.style.opacity = "0"; placed = false; return; }
      const instant = !placed || !motionAllowed(box);
      pill.style.transition = instant ? "none" : "";
      pill.style.opacity = "1";
      pill.style.width = `${on.offsetWidth}px`;
      pill.style.height = `${on.offsetHeight}px`;
      pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
      if (instant) { void pill.offsetWidth; pill.style.transition = ""; }
      placed = true;
    };
    place();
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(place) : null;
    mo?.observe(box, { subtree: true, attributes: true, attributeFilter: ["aria-checked", "aria-selected", "aria-current"] });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    ro?.observe(box);
    return () => { mo?.disconnect(); ro?.disconnect(); };
  }, []);
  return <span ref={ref} className={`ar-glide${className ? ` ${className}` : ""}`} aria-hidden="true" />;
}

/** A check that draws itself (decorative). */
export function DrawnCheck({ className }: { className?: string }) {
  return (
    <svg className={`ar-draw${className ? ` ${className}` : ""}`} viewBox="0 0 24 24" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
    </svg>
  );
}
