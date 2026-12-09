/**
 * A page can give the widget a place to live: any element marked
 * `data-alpharecall-dock` (the marketing hero, a 404 page). There is still one
 * widget and one conversation. While it is closed the panel sits over the slot
 * instead of hiding, and the launcher only comes back once the slot has scrolled
 * out of view. The panel stays in the widget's own root, outside the host theme's
 * CSS: the slot only reserves the space and supplies size and corner radius.
 * The slot must scroll with the page: the panel is not moved on scroll, so a sticky
 * or fixed slot would stay on screen with the chat gone from it.
 *
 * No React here: the launcher (src/launcher) looks for a slot before the app loads.
 */
export const DOCK_SELECTOR = "[data-alpharecall-dock]";

export type DockFrame = { top: number; left: number; width: number; height: number; radius: string };

export const findDockSlot = (): HTMLElement | null =>
  typeof document === "undefined" ? null : document.querySelector<HTMLElement>(DOCK_SELECTOR);

/** A slot hidden at this breakpoint counts as no slot at all. */
export const findVisibleDockSlot = (): HTMLElement | null => {
  const slot = findDockSlot();
  return slot && slot.getClientRects().length > 0 ? slot : null;
};
