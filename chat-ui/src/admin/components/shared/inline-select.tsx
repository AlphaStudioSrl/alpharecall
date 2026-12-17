import { useState, useRef, useEffect, useCallback, useId, useLayoutEffect, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { SurfacePortal } from "@/components/ui/surface-portal";
import { ChevronDown, Check } from "@/components/icons";
import { cn } from "@/lib/utils";
import { createT, getStoredLang } from "@/admin/lib/i18n";

interface SelectOption {
  value: string;
  label: string;
}

interface InlineSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  /** id of the visible label element; gives the trigger an accessible name */
  ariaLabelledby?: string;
  ariaLabel?: string;
}

const MENU_MAX_HEIGHT = 240;
/** The menu grows to its longest option up to this (owner 2026-12-17: a short trigger cut "Integrazioni" to "Integraz..."). */
const MENU_MAX_WIDTH = 360;
/** Letters typed within this pause make one type-ahead search ("eu" for Europe/...). */
const TYPEAHEAD_MS = 600;

/**
 * Custom select dropdown. The menu is portaled to document.body with fixed
 * positioning so it can never be clipped by overflow-hidden ancestors
 * (collapsible sections, cards, scroll containers).
 *
 * Keyboard: focus stays on the trigger (a combobox) and moves through the
 * options with aria-activedescendant: arrows, Home/End, typing the first
 * letters, Enter or Space to choose, Escape or Tab to close. Before, the
 * options could only be clicked, so the business timezone (~420 zones) could
 * not be changed without a mouse.
 */
export function InlineSelect({
  value,
  onChange,
  options,
  placeholder,
  className,
  ariaLabelledby,
  ariaLabel,
}: InlineSelectProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [pos, setPos] = useState<{ top: number; left: number; right: number; width: number; above: boolean; alignRight: boolean } | null>(null);
  const listId = useId();
  const optionId = (index: number) => `${listId}-o${index}`;

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const openMenu = useCallback((index: number) => {
    setActive(index);
    setOpen(true);
  }, []);

  const handleSelect = useCallback(
    (val: string) => {
      onChange(val);
      setOpen(false);
      // A click on an option leaves the focus on the page; bring it back.
      triggerRef.current?.focus();
    },
    [onChange]
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimated = Math.min(MENU_MAX_HEIGHT, options.length * 36 + 8);
    const spaceBelow = window.innerHeight - rect.bottom;
    const above = spaceBelow < estimated + 8 && rect.top > estimated + 8;
    // Near the window's right edge a menu wider than its trigger opens towards the left, from the trigger's right side.
    const alignRight = rect.left + Math.max(rect.width, MENU_MAX_WIDTH) > window.innerWidth - 8;
    setPos({
      top: above ? rect.top - 4 : rect.bottom + 4,
      left: rect.left,
      right: window.innerWidth - rect.right,
      width: rect.width,
      above,
      alignRight,
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, updatePosition]);

  // Keep the active option in view as the keys move it.
  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(optionId(active))?.scrollIntoView?.({ block: "nearest" });
    // optionId only depends on listId, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active, pos]);

  // Reposition while open on scroll (any scroller) and resize
  useEffect(() => {
    if (!open) return;
    const handler = () => updatePosition();
    window.addEventListener("resize", handler);
    window.addEventListener("scroll", handler, true);
    return () => {
      window.removeEventListener("resize", handler);
      window.removeEventListener("scroll", handler, true);
    };
  }, [open, updatePosition]);

  // Close on outside click (trigger and portaled menu are separate subtrees)
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Escape closes it wherever the focus is (Safari does not focus a clicked button).
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open]);

  /** The next option whose label starts with what was typed, from the active one on. */
  const typeAhead = (key: string): number => {
    const now = Date.now();
    const text = now - typed.current.at < TYPEAHEAD_MS ? typed.current.text + key.toLowerCase() : key.toLowerCase();
    typed.current = { text, at: now };
    const start = active >= 0 ? active : selectedIndex;
    // A first letter moves on from the current option; more letters refine it.
    const from = text.length === 1 ? start + 1 : Math.max(start, 0);
    for (let step = 0; step < options.length; step++) {
      const index = (from + step) % options.length;
      if (options[index].label.toLowerCase().startsWith(text)) return index;
    }
    return -1;
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!options.length) return;
    const last = options.length - 1;
    const current = active >= 0 ? active : selectedIndex;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!open) openMenu(selectedIndex >= 0 ? selectedIndex : 0);
        else setActive(Math.min(last, current + 1));
        return;
      case "ArrowUp":
        event.preventDefault();
        if (!open) openMenu(selectedIndex >= 0 ? selectedIndex : last);
        else setActive(Math.max(0, current - 1));
        return;
      case "Home":
        if (!open) return;
        event.preventDefault();
        setActive(0);
        return;
      case "End":
        if (!open) return;
        event.preventDefault();
        setActive(last);
        return;
      case "Enter":
      case " ":
        // The button's own click would toggle the menu again.
        event.preventDefault();
        if (!open) openMenu(selectedIndex >= 0 ? selectedIndex : 0);
        else if (active >= 0) handleSelect(options[active].value);
        else setOpen(false);
        return;
      case "Escape":
        if (!open) return;
        event.preventDefault();
        setOpen(false);
        return;
      case "Tab":
        if (open) setOpen(false);
        return;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const found = typeAhead(event.key);
          if (found < 0) return;
          event.preventDefault();
          if (!open) openMenu(found);
          else setActive(found);
        }
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-labelledby={ariaLabelledby}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openMenu(selectedIndex))}
        onKeyDown={onKeyDown}
        className={cn(
          "ar-ui-select flex h-10 w-full items-center justify-between rounded-md border-0 bg-muted px-3 py-2 text-sm text-foreground",
          "disabled:cursor-not-allowed disabled:opacity-50",
          !selectedOption && "text-muted-foreground",
          className
        )}
      >
        <span className="truncate">
          {selectedOption ? selectedOption.label : placeholder ?? createT(getStoredLang())("common.choose")}
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && pos &&
        <SurfacePortal>
          <div
            ref={menuRef}
            className="ar-ui-menu fixed rounded-md border-0 bg-popover text-popover-foreground shadow-lg overflow-hidden animate-in fade-in-0 zoom-in-95"
            // Inside a modal dialog the body is pointer-events:none and the
            // dialog dismisses on any pointerdown outside its subtree; this
            // menu lives outside it (portal), so opt back in and keep the
            // pointerdown from reaching the dialog's document listener.
            onPointerDown={(event) => event.stopPropagation()}
            style={{
              top: pos.above ? undefined : pos.top,
              bottom: pos.above ? window.innerHeight - pos.top : undefined,
              left: pos.alignRight ? undefined : pos.left,
              right: pos.alignRight ? pos.right : undefined,
              minWidth: pos.width,
              width: "max-content",
              maxWidth: `min(${MENU_MAX_WIDTH}px, calc(100vw - 16px))`,
              zIndex: 100000,
              pointerEvents: "auto",
            }}
          >
            <div
              id={listId}
              role="listbox"
              aria-labelledby={ariaLabelledby}
              aria-label={ariaLabel}
              className="ar-ui-menu-list max-h-60 overflow-y-auto py-1"
            >
              {options.map((option, index) => (
                <div
                  key={option.value}
                  id={optionId(index)}
                  role="option"
                  aria-selected={value === option.value}
                  onClick={() => handleSelect(option.value)}
                  onMouseEnter={() => setActive(index)}
                  className={cn(
                    "ar-ui-option flex w-full cursor-pointer items-center gap-2 py-2 pl-3 pr-4 text-sm transition-colors",
                    "hover:bg-muted/50",
                    value === option.value && "bg-muted",
                    index === active && "bg-muted/50"
                  )}
                >
                  <Check
                    aria-hidden="true"
                    className={cn(
                      "size-3.5 shrink-0",
                      value === option.value ? "opacity-100" : "opacity-0"
                    )}
                  />
                  <span className="truncate">{option.label}</span>
                </div>
              ))}
            </div>
          </div>
        </SurfacePortal>}
    </>
  );
}
