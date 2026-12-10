/**
 * Holds the host page still behind the phone panel. overflow:hidden on html/body alone is not
 * enough: iOS Safari before 16 still scrolls the body by touch, and with the keyboard up iOS
 * scrolls the document to reveal the focused field. Pinning the body with position:fixed at
 * its current offset stops both; the offset is given back on release, without smooth scrolling.
 */
type Saved = {
  x: number;
  y: number;
  style: Pick<CSSStyleDeclaration, "position" | "top" | "left" | "width" | "overflow">;
};

let saved: Saved | null = null;

const noop = () => {};

export function lockPageScroll(): () => void {
  if (typeof document === "undefined" || saved) return noop;
  const body = document.body;
  const x = window.scrollX || 0;
  const y = window.scrollY || 0;
  const { position, top, left, width, overflow } = body.style;
  const mine: Saved = { x, y, style: { position, top, left, width, overflow } };
  saved = mine;
  body.style.position = "fixed";
  body.style.top = `${-y}px`;
  body.style.left = `${-x}px`;
  body.style.width = "100%";
  body.style.overflow = "hidden";
  return () => {
    if (saved !== mine) return;
    saved = null;
    Object.assign(body.style, mine.style);
    if (window.scrollX === mine.x && window.scrollY === mine.y) return;
    try {
      window.scrollTo({ top: mine.y, left: mine.x, behavior: "instant" as ScrollBehavior });
    } catch {
      /* no scrolling here (tests) */
    }
  };
}

export function pageScrollLocked() {
  return saved !== null;
}
