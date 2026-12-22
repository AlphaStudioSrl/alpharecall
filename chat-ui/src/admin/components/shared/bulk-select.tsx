/**
 * Multi-select and bulk actions for the admin lists (feat-029).
 *
 * Two selection styles, picked by the owner per list:
 *
 *   a  tables: a narrow checkbox column on every row, one in the header;
 *   c  Conversazioni: the checkbox takes the avatar's place on hover
 *      (long-press on touch), and every row shows it once one is ticked.
 *
 * Both share the selection model (useBulkSelection), the bar at the bottom of
 * the list (BulkBar), the "Seleziona tutte le N" step (SelectAllBanner) and
 * the request helpers: a bulk action is one request per batch of at most 500
 * records (postBulk), never one request per row. "All N" (a filter) is worked
 * through one page per request until the server says it is finished, and the
 * bar shows how far it got (bulkProgressText).
 */
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { apiFetch, errorText } from "@/admin/lib/api";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber } from "@/admin/lib/format";
import { cn } from "@/admin/lib/utils";
import { X } from "@/components/icons";
import "./bulk-select.css";

export type SelectionStyle = "a" | "c";

type T = (key: string) => string;

export interface BulkSelection {
  style: SelectionStyle;
  /** Checkboxes are on screen for every row (a always; c once one is ticked). */
  showAll: boolean;
  /** A row click toggles its row instead of opening it (c while selecting). */
  clickToggles: boolean;
  isSelected: (key: string) => boolean;
  toggle: (key: string) => void;
  /** The header checkbox: every loaded row, or none. */
  toggleLoaded: () => void;
  header: boolean | "indeterminate";
  /** Every record matching the filter is selected, loaded or not ("Seleziona tutte le N"). */
  allMatching: boolean;
  selectAllMatching: () => void;
  clear: () => void;
  /** How many records the selection stands for. */
  count: number;
  loadedCount: number;
  total: number;
  /** The selected loaded keys (with allMatching, every loaded key). */
  selectedKeys: string[];
  /** Keep exactly these rows selected (the ones a bulk action could not change). */
  selectOnly: (keys: Iterable<string>) => void;
}

/**
 * The selection over a list. `loadedKeys` are the rows on screen, `total` the
 * records matching the current filter and search (loaded or not); a change of
 * `scope` (filter, search) clears the selection. Rows that leave the list (a
 * delete, a reload) leave the selection with them.
 */
export function useBulkSelection(loadedKeys: string[], total: number, scope: string, style: SelectionStyle = "a"): BulkSelection {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [allMatching, setAllMatching] = useState(false);

  useEffect(() => {
    setPicked(new Set());
    setAllMatching(false);
  }, [scope]);

  const selectedKeys = useMemo(
    () => (allMatching ? loadedKeys : loadedKeys.filter((k) => picked.has(k))),
    [allMatching, loadedKeys, picked],
  );
  const loadedCount = loadedKeys.length;
  const fullTotal = Math.max(total, loadedCount);
  const count = allMatching ? fullTotal : selectedKeys.length;
  const everyLoaded = loadedCount > 0 && selectedKeys.length === loadedCount;
  const header: boolean | "indeterminate" = everyLoaded ? true : selectedKeys.length ? "indeterminate" : false;

  // An "all N" selection ends when nothing matches any more (everything deleted).
  useEffect(() => {
    if (allMatching && loadedCount === 0) setAllMatching(false);
  }, [allMatching, loadedCount]);

  // `toggle` keeps one identity (memoised rows hold across polls): it reads these through a ref.
  const latest = useRef({ allMatching, loadedKeys });
  latest.current = { allMatching, loadedKeys };
  const toggle = useCallback((key: string) => {
    if (latest.current.allMatching) {
      // Unticking one row of "all N" leaves the loaded rows but that one.
      setAllMatching(false);
      setPicked(new Set(latest.current.loadedKeys.filter((k) => k !== key)));
      return;
    }
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setPicked(new Set());
    setAllMatching(false);
  }, []);

  const toggleLoaded = useCallback(() => {
    if (everyLoaded) clear();
    else setPicked(new Set(loadedKeys));
  }, [everyLoaded, loadedKeys, clear]);

  // Esc lets go of the selection (not while a dialog or a menu is open: Esc closes that).
  const active = count > 0;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("[role='dialog'], [role='menu'], [role='alertdialog']")) return;
      clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, clear]);

  const isSelected = useCallback((key: string) => allMatching || picked.has(key), [allMatching, picked]);
  const selectAllMatching = useCallback(() => setAllMatching(true), []);
  const selectOnly = useCallback((keys: Iterable<string>) => {
    setAllMatching(false);
    setPicked(new Set(keys));
  }, []);

  return {
    style,
    showAll: style === "a" || count > 0,
    clickToggles: style === "c" && count > 0,
    isSelected,
    toggle,
    toggleLoaded,
    header,
    allMatching,
    selectAllMatching,
    clear,
    count,
    loadedCount,
    total: fullTotal,
    selectedKeys,
    selectOnly,
  };
}

/** A row's checkbox. Clicks stay on it: the row behind does not open. */
export function RowCheck({ checked, onToggle, label, className, disabled }: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <span className={cn("ar-bulk-check", className)} onClick={stop} onKeyDown={stop} onPointerDown={stop}>
      <Checkbox checked={checked} onCheckedChange={onToggle} aria-label={label} disabled={disabled} />
    </span>
  );
}

/** The header checkbox: all loaded rows, some (a dash) or none. */
export function HeaderCheck({ selection, label, className }: { selection: BulkSelection; label: string; className?: string }) {
  return (
    <span className={cn("ar-bulk-check", className)} onClick={stop} onKeyDown={stop}>
      <Checkbox
        checked={selection.header}
        onCheckedChange={selection.toggleLoaded}
        aria-label={label}
        disabled={selection.loadedCount === 0}
      />
    </span>
  );
}

/** The width of style a's checkbox column, first in a SoftTable's `columns`. */
export const BULK_COL = "var(--ar-bulk-colw, 20px)";

/** Style a: a row's checkbox cell. */
export function CheckCell({ checked, onToggle, label, disabled }: { checked: boolean; onToggle: () => void; label: string; disabled?: boolean }) {
  return (
    <div role="cell" className="ark-td ar-bulk-col">
      <RowCheck checked={checked} onToggle={onToggle} label={label} disabled={disabled} />
    </div>
  );
}

/** Style a: the header's checkbox cell. */
export function CheckHeadCell({ selection, label }: { selection: BulkSelection; label: string }) {
  return (
    <div role="columnheader" className="ark-td ar-bulk-col">
      <HeaderCheck selection={selection} label={label} />
    </div>
  );
}

/**
 * Long-press on touch (style c): holding a row for half a second selects it,
 * and the click that follows the lift is swallowed so the row does not open.
 */
export function useLongPress(onLongPress: () => void, delay = 450) {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);
  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      fired.current = false;
      if (e.pointerType !== "touch") return;
      cancel();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        fired.current = true;
        navigator.vibrate?.(10);
        onLongPress();
      }, delay);
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    // A scroll that starts on a row is not a long-press.
    onPointerMove: (e: React.PointerEvent) => { if (e.pointerType === "touch" && (Math.abs(e.movementX) > 6 || Math.abs(e.movementY) > 6)) cancel(); },
    onContextMenu: (e: React.MouseEvent) => { if (fired.current) e.preventDefault(); },
    /** Call first in the row's click handler: true when the click ends a long-press. */
    consumeClick: () => {
      if (!fired.current) return false;
      fired.current = false;
      return true;
    },
  };
}

/**
 * The Gmail step: once every loaded row is ticked and the filter matches more
 * records than are loaded, offer the rest ("Seleziona tutte le N").
 */
export function SelectAllBanner({ selection, loadedText, allText, selectAllLabel, clearLabel, className }: {
  selection: BulkSelection;
  /** "Sono selezionate le 28 richieste caricate." */
  loadedText: string;
  /** "Sono selezionate tutte le 40 richieste." */
  allText: string;
  /** "Seleziona tutte le 40" */
  selectAllLabel: string;
  clearLabel: string;
  className?: string;
}) {
  const everyLoaded = selection.header === true;
  if (!everyLoaded || selection.total <= selection.loadedCount) return null;
  return (
    <div className={cn("ar-bulk-banner", className)} role="status">
      {selection.allMatching ? (
        <>
          <span>{allText}</span>
          <button type="button" className="ar-bulk-link" onClick={selection.clear}>{clearLabel}</button>
        </>
      ) : (
        <>
          <span>{loadedText}</span>
          <button type="button" className="ar-bulk-link" onClick={selection.selectAllMatching}>{selectAllLabel}</button>
        </>
      )}
    </div>
  );
}

/**
 * The bar at the bottom of the list while something is selected: the count,
 * the actions, and a way to let go. It sticks to the bottom of the viewport
 * (or of the pane) while the list scrolls under it; the list keeps room for it
 * at its end (`ar-bulk-room`), so the last rows can always be scrolled clear.
 */
export function BulkBar({ countText, actions, onClear, clearLabel, className, visible, busy, many, progress }: {
  countText: string;
  actions: ReactNode;
  onClear: () => void;
  clearLabel: string;
  className?: string;
  visible: boolean;
  /** A bulk request is running: the actions wait. */
  busy?: boolean;
  /** Three or more actions: the clear button keeps only its X (its name stays as tooltip and accessible name). */
  many?: boolean;
  /** While an "all N" run goes page by page, the count gives way to this ("Eliminazione: 500 di 2.000"). */
  progress?: (state: BulkProgress) => string;
}) {
  const running = useBulkProgress();
  // The progress line counts against the selection as it stood when the run
  // began: a delete clears the selection and takes the loaded rows at once,
  // and the bar stays on screen with its "500 di 2.000" to the end.
  const frozen = useRef(progress);
  if (!running && visible) frozen.current = progress;
  const line = running ? frozen.current : undefined;
  if (!visible && !line) return null;
  const text = running && line ? line(running) : countText;
  return (
    <div className={cn("ar-bulk-dock", many && "ar-bulk-many", className)}>
      <div className="ar-bulk-bar" role="toolbar" aria-label={countText} aria-busy={busy || undefined}>
        <span className="ar-bulk-count" aria-live="polite">{text}</span>
        <span className="ar-bulk-sep" aria-hidden="true" />
        <span className="ar-bulk-actions">{actions}</span>
        <button type="button" className="ar-bulk-btn ar-bulk-clear" onClick={onClear} title={clearLabel} disabled={busy}>
          <X aria-hidden="true" />
          <span className="ar-bulk-clear-text">{clearLabel}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * A button of the bar (ink on ink: the bar's own look, not a Button variant):
 * an icon and its name (in narrow places the actions wrap onto a second row
 * instead of losing their names). Forwards its ref for menu triggers.
 */
export const BulkButton = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & {
  danger?: boolean;
  icon?: ReactNode;
  label: string;
  /** After the label (a menu's chevron). */
  trailing?: ReactNode;
}>(
  function BulkButton({ danger, className, icon, label, trailing, ...rest }, ref) {
    return (
      <button ref={ref} type="button" title={label} className={cn("ar-bulk-btn", danger && "ar-bulk-danger", className)} {...rest}>
        {icon}
        <span className="ar-bulk-label">{label}</span>
        {trailing}
      </button>
    );
  },
);

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/* ------------------------------------------------------------------ */
/*  Requests                                                           */
/* ------------------------------------------------------------------ */

/** One record a bulk route could not act on, and why ("not_found", "no_status", ...). */
export interface BulkFailure {
  id: string | number;
  kind?: string;
  reason?: string;
}

/** What every bulk route answers. */
export interface BulkResult {
  done: number;
  failed: BulkFailure[];
  /** An "all N" run stopped on an error before the end: the records after it were not touched. */
  stopped?: boolean;
}

/** What an "all N" run is doing and how many records it has been through so far. */
export interface BulkProgress {
  verb: BulkVerb;
  processed: number;
}
export type BulkVerb = "delete" | "update" | "erase";

// One run at a time (the bar's actions wait while one goes): a tiny store the
// bar reads, so a hook that runs the requests needs no extra state for it.
let progressNow: BulkProgress | null = null;
const progressListeners = new Set<() => void>();
function setBulkProgress(next: BulkProgress | null) {
  progressNow = next;
  for (const listener of progressListeners) listener();
}
function subscribeProgress(listener: () => void) {
  progressListeners.add(listener);
  return () => { progressListeners.delete(listener); };
}
/** Hear every change of the progress (the bar uses useBulkProgress). */
export function watchBulkProgress(listener: (progress: BulkProgress | null) => void): () => void {
  return subscribeProgress(() => listener(progressNow));
}
export function useBulkProgress(): BulkProgress | null {
  return useSyncExternalStore(subscribeProgress, () => progressNow, () => null);
}

/** The bar's progress line for a run over `total` records ("Eliminazione: 500 di 2.000"). */
export function bulkProgressText(t: T, total: number) {
  return ({ verb, processed }: BulkProgress) =>
    interpolate(t(`bulk.progress.${verb}`), { done: formatNumber(Math.min(processed, total)), total: formatNumber(total) });
}

/** The API's cap on ids per bulk request. */
export const BULK_BATCH = 500;

export function chunks<T>(rows: T[], size = BULK_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

function asResult(res: unknown, sent: number): BulkResult {
  const body = (res && typeof res === "object" ? res : {}) as { done?: unknown; failed?: unknown };
  const failed = Array.isArray(body.failed)
    ? body.failed.filter((f): f is BulkFailure => !!f && typeof f === "object" && "id" in f)
    : [];
  const done = typeof body.done === "number" ? body.done : Math.max(0, sent - failed.length);
  return { done, failed };
}

/**
 * Send a bulk action: one POST per batch of at most 500 ids (`ids` names the
 * id field of the body, `rows` its values), or a filter ("all N"). The
 * answers add up. A batch that fails as a whole after others went through
 * reports its ids as failed (reason "request") instead of throwing, so the
 * rows already changed stay changed; the first batch failing throws.
 *
 * A filter goes with an explicit `all: true` and is worked through one page
 * per POST (app/bulk_actions.py): each answer says where the next page starts
 * (`next_after`, null when finished) and the scope frozen on the first call
 * (`upto_id`), both sent back as they came. The run stops on a page the
 * server could not apply (a failure with reason "error") or a request that
 * fails after the first: what was done stays done, `stopped` says the rest
 * was not reached.
 */
export async function postBulk<R>(
  path: string,
  body: Record<string, unknown>,
  target: { field: string; rows: R[] } | { filter: Record<string, unknown>; verb?: BulkVerb },
  idOf: (row: R) => string | number = (row) => row as unknown as string | number,
): Promise<BulkResult> {
  if ("filter" in target) return postBulkFilter(path, body, target.filter, target.verb ?? "update");
  const total: BulkResult = { done: 0, failed: [] };
  const batches = chunks(target.rows);
  for (let i = 0; i < batches.length; i += 1) {
    const batch = batches[i];
    try {
      const res = await apiFetch<unknown>(path, { method: "POST", body: JSON.stringify({ ...body, [target.field]: batch }) });
      const part = asResult(res, batch.length);
      total.done += part.done;
      total.failed.push(...part.failed);
    } catch (error) {
      if (i === 0) throw error;
      // Richieste rows are {kind, id}: the failure keeps the kind, as the server's do.
      total.failed.push(...batch.map((row) => {
        const kind = row && typeof row === "object" && "kind" in row ? String((row as { kind: unknown }).kind) : undefined;
        return { id: idOf(row), reason: "request", ...(kind ? { kind } : {}) };
      }));
    }
  }
  return total;
}

/** A safety net: no run pages for ever, whatever a server answers. */
const MAX_PAGES = 2000;

async function postBulkFilter(path: string, body: Record<string, unknown>, filter: Record<string, unknown>, verb: BulkVerb): Promise<BulkResult> {
  const total: BulkResult = { done: 0, failed: [] };
  let after: unknown = null;
  let upto: unknown = null;
  setBulkProgress({ verb, processed: 0 });
  try {
    for (let page = 0; page < MAX_PAGES; page += 1) {
      let res: unknown;
      try {
        res = await apiFetch<unknown>(path, {
          method: "POST",
          body: JSON.stringify({ ...body, filter, all: true, ...(page ? { after, upto_id: upto } : {}) }),
        });
      } catch (error) {
        if (page === 0) throw error;
        total.stopped = true;
        break;
      }
      const part = asResult(res, 0);
      total.done += part.done;
      total.failed.push(...part.failed);
      const answer = (res && typeof res === "object" ? res : {}) as { next_after?: unknown; upto_id?: unknown };
      const next = answer.next_after ?? null;
      setBulkProgress({ verb, processed: total.done + total.failed.length });
      if (next === null) break;
      if (part.failed.some((f) => f.reason === "error") || JSON.stringify(next) === JSON.stringify(after)) {
        total.stopped = true;
        break;
      }
      after = next;
      upto = answer.upto_id ?? null;
    }
  } finally {
    setBulkProgress(null);
  }
  return total;
}

/**
 * The toast after a bulk action: what was done, or how many did not go
 * through (the bar's failure toast always names that number), or where an
 * "all N" run stopped.
 */
export function bulkToast(t: T, result: BulkResult, doneText: (n: string) => string) {
  const failed = result.failed.length;
  if (result.stopped) {
    const vars = { done: formatNumber(result.done), failed: formatNumber(failed) };
    toast.error(interpolate(t(failed === 1 ? "bulk.stoppedFailedOne" : failed ? "bulk.stoppedFailed" : "bulk.stopped"), vars));
    return;
  }
  if (!failed) {
    toast.success(doneText(formatNumber(result.done)));
    return;
  }
  const vars = { failed: formatNumber(failed), total: formatNumber(result.done + failed), done: formatNumber(result.done) };
  const key = result.done ? "bulk.partial" : "bulk.noneDone";
  toast.error(interpolate(t(failed === 1 ? `${key}One` : key), vars));
}

/** A bulk request that failed outright (nothing changed). */
export function bulkError(t: T, error: unknown) {
  toast.error(errorText(error, t("bulk.failed")));
}

/** "3 selezionate" in the list's own words (`<prefix>.selectedOne` / `.selectedMany`). */
export function selectedText(t: T, prefix: string, n: number): string {
  return interpolate(t(`${prefix}.${n === 1 ? "selectedOne" : "selectedMany"}`), { n: formatNumber(n) });
}

/** Keys that failed, as the selection keys a list uses (`key(failure)`). */
export function failedKeys(result: BulkResult, key: (f: BulkFailure) => string): Set<string> {
  return new Set(result.failed.map(key));
}
