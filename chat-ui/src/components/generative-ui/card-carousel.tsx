import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cardCopy } from "@/lib/card-copy";
import { PRODUCT_LINK_EVENT } from "@/lib/product-format";
import { NumberTicker } from "@/lib/card-motion";

export type CarouselCard = {
  id: string;
  title: string;
  sub?: string;
  price?: string;
  /** What the price is for, after the amount ("a notte"). */
  priceUnit?: string;
  /** A second, quieter price line ("258 € per 3 notti" under "86 € a notte"). */
  priceNote?: string;
  /** The badge says the last one is left ("1 camera disponibile"). */
  low?: boolean;
  image?: string;
  badge?: string;
  /** The small tinted button at the bottom right ("Chiedi", "Vedi"). */
  action?: { label: string; ariaLabel?: string; onClick?: () => void; href?: string };
  /**
   * The whole card opens this page (a product on the store). A page of this
   * site opens in the same tab, another site in a new one. The action then
   * only labels the link.
   */
  link?: { href: string; sameSite: boolean; ariaLabel?: string };
};

const safeHref = (value?: string) => {
  if (!value) return null;
  try {
    const url = new URL(value, window.location.origin);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};

/** The price at the foot of a card ("<b>86 €</b> a notte"), with its note under it when there is one. */
function CardPrice({ price, unit, note }: { price?: string; unit?: string; note?: string }) {
  if (!price && !note) return <span />;
  const main = price ? <span className="ar-carousel-price"><b>{price}</b>{unit ? ` ${unit}` : null}</span> : null;
  if (!note) return main;
  return (
    <span className="ar-carousel-prices">
      {main}
      <small className="ar-carousel-total">{note}</small>
    </span>
  );
}

/** How far a mouse must move before a press becomes a drag (and stops being a click). */
export const DRAG_THRESHOLD = 6;
/** A drag shorter than this settles on the nearest card; a longer one moves on a card. */
const FLICK = 30;

const reducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The card a drag settles on. `stops` are the scroll positions where each card
 * starts, `current` where the drag left the row, `delta` how far the pointer
 * moved (negative: dragged left, so the row moves forward).
 */
export function snapIndex(stops: number[], current: number, delta: number): number {
  if (!stops.length) return 0;
  let nearest = 0;
  for (let i = 1; i < stops.length; i++) {
    if (Math.abs(stops[i] - current) < Math.abs(stops[nearest] - current)) nearest = i;
  }
  if (Math.abs(delta) < FLICK) return nearest;
  if (delta < 0) {
    const next = stops.findIndex((stop) => stop > current + 1);
    return next === -1 ? stops.length - 1 : next;
  }
  for (let i = stops.length - 1; i >= 0; i--) if (stops[i] < current - 1) return i;
  return 0;
}

/** Where each card starts, as scroll positions of the row (snap-align start, scroll-padding). */
function cardStops(track: HTMLElement): number[] {
  const padding = parseFloat(getComputedStyle(track).scrollPaddingLeft) || 0;
  const origin = track.getBoundingClientRect().left - track.scrollLeft;
  const max = Math.max(0, track.scrollWidth - track.clientWidth);
  return Array.from(track.children).map((card) =>
    Math.min(max, Math.max(0, (card as HTMLElement).getBoundingClientRect().left - origin - padding)));
}

/** The card stops without repeats (the last cards may share the row's end): empty without a layout. */
function distinctStops(track: HTMLElement): number[] {
  const stops: number[] = [];
  for (const stop of cardStops(track)) if (!stops.length || stop - stops[stops.length - 1] > 2) stops.push(stop);
  return stops;
}

/**
 * A row of cards that scrolls sideways (scroll-snap, the browser's own
 * scroller: touch and trackpads are untouched). Around it: dots for the
 * pages, previous/next arrows, left/right arrow keys, and a mouse drag that
 * moves the row and settles on a card without opening the one it ended on.
 */
export function CarouselFrame({ label, meta, className, trackClassName, count, children }: {
  label?: string;
  /** What the row shows, in the bar above it ("19-21 dic · 2 notti · 2 ospiti"). */
  meta?: string;
  className?: string;
  trackClassName?: string;
  /** The number of cards: the pages are measured again when it changes. */
  count: number;
  children: React.ReactNode;
}) {
  const copy = cardCopy();
  const scroller = React.useRef<HTMLUListElement>(null);
  const [page, setPage] = React.useState(0);
  const [pages, setPages] = React.useState(1);

  const measure = React.useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    // One page per card where the cards can be measured (picker A: the counter counts cards).
    const stops = distinctStops(el);
    if (stops.length > 1) {
      setPages(stops.length);
      let nearest = 0;
      stops.forEach((stop, i) => { if (Math.abs(stop - el.scrollLeft) < Math.abs(stops[nearest] - el.scrollLeft)) nearest = i; });
      setPage(nearest);
      return;
    }
    const width = el.clientWidth || 1;
    const count = Math.max(1, Math.ceil((el.scrollWidth - 4) / width));
    setPages(count);
    const atEnd = el.scrollLeft + width >= el.scrollWidth - 4;
    setPage(atEnd ? count - 1 : Math.round(el.scrollLeft / width));
  }, []);

  React.useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onScroll) : null;
    observer?.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, [measure, count]);

  // Mouse drag. Native listeners: the click that ends a drag is stopped in the
  // capture phase, before the card's own link or button sees it.
  React.useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let start: { x: number; left: number; id: number } | null = null;
    let dragging = false;
    let swallowClick = false;
    let settle = 0;

    const end = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const delta = event.clientX - start.x;
      start = null;
      if (!dragging) return;
      dragging = false;
      swallowClick = true;
      // The click (if any) comes right after pointerup; nothing else should be swallowed.
      window.setTimeout(() => { swallowClick = false; }, 0);
      try { el.releasePointerCapture?.(event.pointerId); } catch { /* already released */ }
      const stops = cardStops(el);
      const target = stops[snapIndex(stops, el.scrollLeft, delta)] ?? el.scrollLeft;
      el.scrollTo({ left: target, behavior: reducedMotion() ? "auto" : "smooth" });
      window.clearTimeout(settle);
      // Snapping comes back once the row has arrived on the card.
      settle = window.setTimeout(() => { delete el.dataset.dragging; }, reducedMotion() ? 0 : 420);
    };
    const down = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      start = { x: event.clientX, left: el.scrollLeft, id: event.pointerId };
      dragging = false;
    };
    const move = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const delta = event.clientX - start.x;
      if (!dragging) {
        if (Math.abs(delta) < DRAG_THRESHOLD) return;
        dragging = true;
        window.clearTimeout(settle);
        el.dataset.dragging = "true";
        try { el.setPointerCapture?.(event.pointerId); } catch { /* the pointer is gone */ }
      }
      event.preventDefault();
      el.scrollLeft = start.left - delta;
    };
    const click = (event: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const noNativeDrag = (event: DragEvent) => event.preventDefault();
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("click", click, true);
    el.addEventListener("dragstart", noNativeDrag);
    return () => {
      window.clearTimeout(settle);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      el.removeEventListener("click", click, true);
      el.removeEventListener("dragstart", noNativeDrag);
    };
  }, []);

  const goTo = (index: number) => {
    const el = scroller.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(pages - 1, index));
    const stops = distinctStops(el);
    const left = stops.length > 1 ? stops[Math.min(clamped, stops.length - 1)] : clamped * el.clientWidth;
    el.scrollTo({ left, behavior: reducedMotion() ? "auto" : "smooth" });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    if ((event.target as HTMLElement).closest?.("input, textarea, select, [contenteditable='true']")) return;
    event.preventDefault();
    goTo(page + (event.key === "ArrowRight" ? 1 : -1));
  };

  const arrows = count > 1;
  return (
    <div className={`ar-carousel${className ? ` ${className}` : ""}`} onKeyDown={onKeyDown}>
      {meta || arrows ? (
        <div className="ar-carousel-bar">
          <span className="ar-carousel-meta">{meta}</span>
          {arrows ? (
            <span className="ar-carousel-nav">
              {pages > 1 ? (
                <span className="ar-carousel-count" aria-hidden="true">
                  <NumberTicker value={String(page + 1)} />{` ${copy.carouselCount(page + 1, pages).replace(/^\d+\s*/, "")}`}
                </span>
              ) : null}
              <button type="button" className="ar-carousel-arrow" aria-label={copy.carouselPrev}
                disabled={page <= 0} onClick={() => goTo(page - 1)}>
                <ChevronLeft aria-hidden="true" />
              </button>
              <button type="button" className="ar-carousel-arrow" aria-label={copy.carouselNext}
                disabled={page >= pages - 1} onClick={() => goTo(page + 1)}>
                <ChevronRight aria-hidden="true" />
              </button>
            </span>
          ) : null}
        </div>
      ) : null}
      <ul ref={scroller} className={`ar-carousel-track${trackClassName ? ` ${trackClassName}` : ""}`} aria-label={label || copy.carouselLabel} data-stagger>
        {children}
      </ul>
      {pages > 1 ? (
        <div className="ar-dots">
          {Array.from({ length: pages }, (_, i) => (
            <button key={i} type="button" className="ar-dot" data-on={i === page ? "true" : undefined}
              aria-label={copy.carouselPage(i + 1, pages)} aria-current={i === page ? "true" : undefined}
              onClick={() => goTo(i)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Swipeable service or product cards (Messenger "Listino e servizi"): the row
 * bleeds to the panel edge, snaps per card and shows where you are with dots.
 */
export function CardCarousel({ items, label, meta }: { items: CarouselCard[]; label?: string; meta?: string }) {
  if (!items.length) return null;

  // Picker A "Schede larghe": nearly full-width cards (the next one peeks in), a bar above.
  return (
    <CarouselFrame label={label} meta={meta} count={items.length} className="ar-carousel--wide">
      {items.map((item) => {
        const href = safeHref(item.action?.href);
        const cardHref = safeHref(item.link?.href);
        if (item.link && cardHref) {
          const sameSite = item.link.sameSite;
          return (
            <li key={item.id} className="ar-carousel-card">
              <a
                className="ar-carousel-link"
                href={cardHref}
                target={sameSite ? undefined : "_blank"}
                rel={sameSite ? undefined : "noopener noreferrer"}
                aria-label={item.link.ariaLabel}
                draggable={false}
                onClick={() => { if (sameSite) window.dispatchEvent(new CustomEvent(PRODUCT_LINK_EVENT, { detail: { href: cardHref } })); }}
              >
                {item.image ? (
                  <img className="ar-carousel-img" src={item.image} alt="" loading="lazy" decoding="async" draggable={false} />
                ) : null}
                <span className="ar-carousel-body">
                  {item.badge ? <span className="ar-carousel-badge" data-low={item.low ? "true" : undefined}>{item.badge}</span> : null}
                  <b className="ar-carousel-title">{item.title}</b>
                  {item.sub ? <small className="ar-carousel-sub">{item.sub}</small> : null}
                  <span className="ar-carousel-foot">
                    <CardPrice price={item.price} unit={item.priceUnit} note={item.priceNote} />
                    {item.action?.label ? <span className="ar-carousel-cta" aria-hidden="true">{item.action.label}</span> : null}
                  </span>
                </span>
              </a>
            </li>
          );
        }
        return (
          <li key={item.id} className="ar-carousel-card">
            {item.image ? (
              <img className="ar-carousel-img" src={item.image} alt="" loading="lazy" decoding="async" draggable={false} />
            ) : null}
            <div className="ar-carousel-body">
              {item.badge ? <span className="ar-carousel-badge" data-low={item.low ? "true" : undefined}>{item.badge}</span> : null}
              <b className="ar-carousel-title">{item.title}</b>
              {item.sub ? <small className="ar-carousel-sub">{item.sub}</small> : null}
              {item.price || item.priceNote || item.action ? (
                <span className="ar-carousel-foot">
                  <CardPrice price={item.price} unit={item.priceUnit} note={item.priceNote} />
                  {item.action && href ? (
                    <a className="ar-carousel-cta" href={href} target="_blank" rel="noopener noreferrer" aria-label={item.action.ariaLabel}>
                      {item.action.label}
                    </a>
                  ) : item.action?.onClick ? (
                    <button type="button" className="ar-carousel-cta" aria-label={item.action.ariaLabel} onClick={item.action.onClick}>
                      {item.action.label}
                    </button>
                  ) : null}
                </span>
              ) : null}
            </div>
          </li>
        );
      })}
    </CarouselFrame>
  );
}
