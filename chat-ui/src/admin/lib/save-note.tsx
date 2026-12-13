/**
 * "Salvato" in the page's head (owner pick 15, 2026-12-13): the settings pages save every change
 * at once (a switch when flipped, a text field when left or on Enter) and say so in one quiet
 * line instead of a toast per change. Only dialogs keep a button.
 *
 * A page wraps itself in <SaveNoteScope> and shows <SaveNote /> in its head. Anything inside
 * that saves reports through useSaveNote(): `track(promise)` for one request, or `begin(key)` /
 * `end(key, ok)` for a save that starts before its request (an autosave waiting out its
 * debounce). A value that was left but cannot be saved (a wrong address, more days than the
 * plan keeps) is `refuse(key)`: the head says "Non salvato" until `clear(key)` (the field
 * saved, went back to the stored value or left the page), never an earlier "Salvato".
 * useSettings reports by itself. Outside a scope useSaveNote() is null and callers keep their
 * toasts.
 */
import { createContext, useContext, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { Check, Loader2 } from "@/components/icons";
import { useApp } from "@/admin/app-context";

type Shown = "idle" | "saving" | "saved" | "failed";

export interface SaveNoteApi {
  begin: (key: string) => void;
  end: (key: string, ok: boolean) => void;
  /** Reports one save; resolves or rejects as the promise does. */
  track: <T>(promise: Promise<T>) => Promise<T>;
  /** A value left that was not sent because it cannot be saved: "Non salvato" until clear(key). */
  refuse: (key: string) => void;
  clear: (key: string) => void;
}

interface Store extends SaveNoteApi {
  subscribe: (listener: () => void) => () => void;
  shown: () => Shown;
}

function createStore(): Store {
  const pending = new Set<string>();
  const refused = new Set<string>();
  let last: "saved" | "failed" | null = null;
  let shown: Shown = "idle";
  let counter = 0;
  const listeners = new Set<() => void>();
  const publish = () => {
    const next: Shown = pending.size > 0 ? "saving" : refused.size > 0 ? "failed" : last ?? "idle";
    if (next === shown) return;
    shown = next;
    listeners.forEach((listener) => listener());
  };
  const begin = (key: string) => {
    pending.add(key);
    publish();
  };
  const end = (key: string, ok: boolean) => {
    pending.delete(key);
    // A failure stays said until a later save of the page succeeds.
    last = ok ? "saved" : "failed";
    publish();
  };
  return {
    begin,
    end,
    refuse: (key) => {
      refused.add(key);
      publish();
    },
    clear: (key) => {
      if (refused.delete(key)) publish();
    },
    track: <T,>(promise: Promise<T>) => {
      const key = `track:${++counter}`;
      begin(key);
      return promise.then(
        (value) => { end(key, true); return value; },
        (error) => { end(key, false); throw error; },
      );
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    shown: () => shown,
  };
}

const SaveNoteContext = createContext<Store | null>(null);

export function SaveNoteScope({ children }: { children: ReactNode }) {
  const store = useRef<Store | null>(null);
  if (!store.current) store.current = createStore();
  return <SaveNoteContext.Provider value={store.current}>{children}</SaveNoteContext.Provider>;
}

/** The page's save note, or null outside a <SaveNoteScope>. */
export function useSaveNote(): SaveNoteApi | null {
  const store = useContext(SaveNoteContext);
  return useMemo(
    () => (store ? { begin: store.begin, end: store.end, track: store.track, refuse: store.refuse, clear: store.clear } : null),
    [store],
  );
}

const NONE = () => () => {};
const IDLE = (): Shown => "idle";

/** "Salvataggio…", "Salvato" or "Non salvato", for the page head. Says nothing before the first save. */
export function SaveNote() {
  const { t } = useApp();
  const store = useContext(SaveNoteContext);
  const shown = useSyncExternalStore(store?.subscribe ?? NONE, store?.shown ?? IDLE, store?.shown ?? IDLE);
  return (
    <span className="ark-save-note" role="status" aria-live="polite" data-state={shown}>
      {shown === "saving" && <><Loader2 className="size-3.5 animate-spin" aria-hidden="true" />{t("common.savingNote")}</>}
      {shown === "saved" && <><Check className="size-3.5" aria-hidden="true" />{t("common.savedNote")}</>}
      {shown === "failed" && t("common.notSavedNote")}
    </span>
  );
}
