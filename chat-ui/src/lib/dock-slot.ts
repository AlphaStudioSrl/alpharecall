import * as React from "react";

import { findDockSlot, type DockFrame } from "@/lib/dock-slot-find";

export { DOCK_SELECTOR, findDockSlot, findVisibleDockSlot, type DockFrame } from "@/lib/dock-slot-find";

/**
 * The docked panel's box, as CSS custom properties on the panel. The panel's inline style reads
 * them (DOCKED_FRAME_STYLE), so following the slot is a style write from the observer callback,
 * in the frame the slot moved, not a React render a frame later.
 */
export const DOCK_FRAME_VARS = {
  top: "--ar-dock-top",
  left: "--ar-dock-left",
  width: "--ar-dock-width",
  height: "--ar-dock-height",
  radius: "--ar-dock-radius",
} as const;

export const DOCKED_FRAME_STYLE = {
  position: "absolute",
  top: `var(${DOCK_FRAME_VARS.top})`,
  left: `var(${DOCK_FRAME_VARS.left})`,
  right: "auto",
  bottom: "auto",
  width: `var(${DOCK_FRAME_VARS.width})`,
  height: `var(${DOCK_FRAME_VARS.height})`,
  maxWidth: "none",
  maxHeight: "none",
  borderRadius: `var(${DOCK_FRAME_VARS.radius})`,
  zIndex: 1,
} as const;

/** Where the slot is, in the coordinates of the panel's containing block. */
function measure(slot: HTMLElement, panel: HTMLElement | null, radius: (rect: DOMRect) => string): DockFrame {
  const rect = slot.getBoundingClientRect();
  const parent = panel?.offsetParent;
  const positioned = parent instanceof HTMLElement && parent !== document.body && parent !== document.documentElement;
  const origin = positioned ? parent.getBoundingClientRect() : { top: -window.scrollY, left: -window.scrollX };
  return {
    top: rect.top - origin.top,
    left: rect.left - origin.left,
    width: rect.width,
    height: rect.height,
    radius: radius(rect),
  };
}

const sameFrame = (a: DockFrame | null, b: DockFrame) =>
  !!a && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height && a.radius === b.radius;

function writeFrame(panel: HTMLElement, frame: DockFrame) {
  panel.style.setProperty(DOCK_FRAME_VARS.top, `${frame.top}px`);
  panel.style.setProperty(DOCK_FRAME_VARS.left, `${frame.left}px`);
  panel.style.setProperty(DOCK_FRAME_VARS.width, `${frame.width}px`);
  panel.style.setProperty(DOCK_FRAME_VARS.height, `${frame.height}px`);
  panel.style.setProperty(DOCK_FRAME_VARS.radius, frame.radius);
}

/**
 * Follows the slot. A slot hidden at this breakpoint has no box, so the widget acts as if there were none.
 * Only that (box or no box) and whether the slot is in view are React state; the geometry is written
 * straight to the panel, so a window drag or content loading above the slot re-renders nothing.
 */
export function useDockSlot(panelRef: React.RefObject<HTMLElement | null>, isOpen: boolean) {
  const [slot] = React.useState(findDockSlot);
  const [hasBox, setHasBox] = React.useState(false);
  const [inView, setInView] = React.useState(false);
  const updateRef = React.useRef<() => void>(() => {});

  React.useLayoutEffect(() => {
    if (!slot) return;
    let written: DockFrame | null = null;
    // getComputedStyle forces a style recalculation: read the corner radius again only when the
    // slot's own size changed (a breakpoint), not on every page height change.
    let radiusFor: { width: number; height: number; value: string } | null = null;
    const radius = (rect: DOMRect) => {
      if (!radiusFor || radiusFor.width !== rect.width || radiusFor.height !== rect.height) {
        radiusFor = { width: rect.width, height: rect.height, value: getComputedStyle(slot).borderRadius };
      }
      return radiusFor.value;
    };
    // State only when it changes: a same-value setState still costs a render here.
    let boxed: boolean | null = null;
    const showBox = (value: boolean) => {
      if (boxed === value) return;
      boxed = value;
      setHasBox(value);
    };
    const update = () => {
      const hidden = slot.getClientRects().length === 0;
      if (hidden) {
        written = null;
        showBox(false);
        return;
      }
      const panel = panelRef.current;
      const next = measure(slot, panel, radius);
      if (panel && !sameFrame(written, next)) {
        writeFrame(panel, next);
        written = next;
      }
      showBox(true);
    };
    updateRef.current = update;
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(slot);
    observer?.observe(document.documentElement);
    window.addEventListener("resize", update);
    window.addEventListener("load", update);
    void document.fonts?.ready.then(update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("load", update);
      updateRef.current = () => {};
    };
  }, [slot, panelRef]);

  // Coming back from floating: the position was last read while the panel was fixed, which
  // has no offset parent. Re-read it before paint, now that the panel is absolute again.
  React.useLayoutEffect(() => {
    updateRef.current();
  }, [isOpen]);

  React.useEffect(() => {
    if (!slot || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setInView(!!entry && entry.intersectionRatio >= 0.25);
        // Content above the slot may have moved it without resizing anything observed.
        updateRef.current();
      },
      { threshold: [0, 0.25, 0.5] },
    );
    observer.observe(slot);
    return () => observer.disconnect();
  }, [slot]);

  return { slot: hasBox ? slot : null, inView: hasBox && inView };
}

/** Puts text in the composer as if typed. Nothing is sent: a visitor's click is what spends a message. */
export function prefillComposer(panel: HTMLElement | null, text: string) {
  const field = panel?.querySelector<HTMLTextAreaElement>(".ar-chat-composer textarea");
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  if (!field || !setValue || field.value) return false;
  setValue.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}
