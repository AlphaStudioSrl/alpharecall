/**
 * The admin's focus ring is for the keyboard only. :focus-visible alone is not
 * enough: a menu or dialog that closes after a mouse pick hands focus back to
 * its button with focus(), and the browser may then draw the ring on it.
 * While the last input was a pointer, <html data-ar-pointer> makes the ring
 * transparent (admin.css, --ar-focus-ring); any key brings it back.
 */
const ATTRIBUTE = "data-ar-pointer";
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);

export function installInputModality(target: Document = document): () => void {
  const root = target.documentElement;
  const pointer = () => root.setAttribute(ATTRIBUTE, "");
  const key = (event: KeyboardEvent) => {
    if (!MODIFIERS.has(event.key)) root.removeAttribute(ATTRIBUTE);
  };
  target.addEventListener("pointerdown", pointer, true);
  target.addEventListener("keydown", key, true);
  return () => {
    target.removeEventListener("pointerdown", pointer, true);
    target.removeEventListener("keydown", key, true);
    root.removeAttribute(ATTRIBUTE);
  };
}

if (typeof document !== "undefined") installInputModality();
