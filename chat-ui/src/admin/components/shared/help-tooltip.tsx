import { useState, useRef, useCallback, useId, useLayoutEffect } from "react";
import { SurfacePortal } from "@/components/ui/surface-portal";
import { HelpCircle } from "@/components/icons";
import { createT } from "@/admin/lib/i18n";
import { cn } from "@/admin/lib/utils";

interface HelpTooltipProps {
  /** The explanation: one or two sentences. */
  text: React.ReactNode;
  /** What the explanation is about (the setting's label), for the button's name. */
  label?: string;
  className?: string;
}

/** The dashboard's language without the app context, so the button works in any tree (tests, portals). */
function buttonName(label?: string): string {
  let lang = "it";
  try { lang = localStorage.getItem("ar-lang") || "it"; } catch { /* no storage: Italian */ }
  const name = createT(lang)("common.moreInfo");
  return label ? `${name}: ${label}` : name;
}

/**
 * The one way the admin explains a setting: a small "?" after a label or a
 * heading, never a sentence under it. The text shows on hover, on keyboard
 * focus and on tap (a second tap, a tap elsewhere or Escape closes it), and is
 * always the button's accessible description, open or not.
 * Portaled into an owned layer to retain its theme without being clipped by a
 * collapsible section or a panel; kept inside the viewport.
 */
export function HelpTooltip({ text, label, className }: HelpTooltipProps) {
  const [show, setShow] = useState(false);
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** What the press found: a tap on an open tooltip closes it, though the focus it gives would open it. */
  const press = useRef<{ touch: boolean; open: boolean } | null>(null);

  const handleEnter = useCallback(() => {
    clearTimeout(hideTimer.current);
    setShow(true);
  }, []);
  const handleLeave = () => {
    hideTimer.current = setTimeout(() => {
      if (document.activeElement !== ref.current) setShow(false);
    }, 150);
  };
  useLayoutEffect(() => () => clearTimeout(hideTimer.current), []);

  const place = useCallback(() => {
    if (!ref.current || !tipRef.current) return;
    const rect = ref.current.getBoundingClientRect();
    const tip = tipRef.current.getBoundingClientRect();
    const above = rect.top - tip.height - 8;
    const below = rect.bottom + 8;
    setPosition({
      top: above >= 8 ? above : Math.max(8, Math.min(below, window.innerHeight - tip.height - 8)),
      left: Math.max(8, Math.min(rect.left + rect.width / 2 - tip.width / 2, window.innerWidth - tip.width - 8)),
    });
  }, []);
  const setTipRef = useCallback((node: HTMLDivElement | null) => {
    tipRef.current = node;
    if (node) place();
  }, [place]);

  useLayoutEffect(() => {
    if (!show) return;
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    // Escape closes the tooltip alone. Heard on the window while it goes down: Radix listens on the
    // document in the capture phase, and a dialog under the "?" would close (and lose its text) first.
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setShow(false);
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (ref.current?.contains(target) || tipRef.current?.contains(target))) return;
      setShow(false);
    };
    window.addEventListener("keydown", dismiss, true);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("keydown", dismiss, true);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, [show, place]);

  return (
    <>
      <button ref={ref} type="button" aria-label={buttonName(label)} aria-describedby={`${id}-text`} aria-expanded={show}
        data-help-tooltip=""
        /* 24 x 24 to tap (WCAG 2.5.8), laid out as the 22 x 22 it was. */
        className={cn("inline-flex shrink-0 align-middle items-center justify-center rounded p-[5px] -m-px text-muted-foreground hover:text-foreground cursor-help", className)}
        onMouseEnter={handleEnter} onMouseLeave={handleLeave} onFocus={handleEnter}
        onBlur={() => setShow(false)}
        onPointerDown={(event) => { press.current = { touch: event.pointerType === "touch" || event.pointerType === "pen", open: show }; }}
        onClick={(event) => {
          // Inside a label or a clickable row the "?" only explains: it never toggles the setting.
          event.preventDefault();
          event.stopPropagation();
          const was = press.current;
          press.current = null;
          setShow(was?.touch ? !was.open : true);
        }}>
        <HelpCircle aria-hidden="true" className="size-3.5" />
      </button>
      {/* Read by a screen reader as the button's description whether or not the tooltip is open. */}
      <span id={`${id}-text`} hidden>{text}</span>
      {show && <SurfacePortal>
        <div
          id={id} ref={setTipRef} role="tooltip"
          onMouseEnter={handleEnter} onMouseLeave={handleLeave}
          style={position}
          className="fixed z-[100001] w-[260px] max-w-[calc(100vw-16px)] px-3 py-2 rounded-md bg-card text-card-foreground border border-border text-xs font-normal leading-relaxed shadow-lg whitespace-normal text-left"
        >
          {text}
        </div>
      </SurfacePortal>}
    </>
  );
}

/**
 * Label with inline help tooltip. With no help it is the label alone, so a
 * caller can pass an optional text through.
 */
export function LabelWithHelp({
  children,
  help,
  label,
  className,
}: {
  children: React.ReactNode;
  help?: React.ReactNode;
  /** The label's words, when `children` is not a plain string. */
  label?: string;
  className?: string;
}) {
  if (!help) return <>{children}</>;
  return (
    <span className={cn("ark-help-line", className)}>
      {children}
      <HelpTooltip text={help} label={label ?? (typeof children === "string" ? children : undefined)} />
    </span>
  );
}
