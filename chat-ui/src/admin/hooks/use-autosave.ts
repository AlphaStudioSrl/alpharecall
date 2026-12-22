/**
 * A form that saves by itself (owner pick 15, 2026-12-13: "everything saves at once"): a switch,
 * a select or a button that changes the values saves right away; a text field saves when it is
 * left (focus goes outside the form's text fields) or on Enter. Nothing is sent while `blocked`
 * (a value the server would refuse: the form shows why), and a save that failed is not tried
 * again until the values change. The page's save note (lib/save-note) says "Salvato", or
 * "Non salvato" once a blocked value is left (or Enter is pressed on it) until it is saved.
 *
 * The form keeps its own draft; `snapshot` names what a save would send now and `dirty` says
 * whether it differs from what the server holds. `save` sends the draft and throws on failure.
 */
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useSaveNote } from "@/admin/lib/save-note";
import { useUnsavedChanges } from "@/admin/lib/leave-guard";

const NOT_TYPED = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);

/** Somewhere the owner types: saving waits until they leave it. */
export function isTextField(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) return !NOT_TYPED.has(target.type);
  return target instanceof HTMLElement && target.isContentEditable;
}

export interface AutosaveOptions {
  /** The element holding the form's fields. */
  ref: RefObject<HTMLElement | null>;
  snapshot: string;
  dirty: boolean;
  blocked?: boolean;
  save: () => Promise<unknown>;
}

export interface Autosave {
  saving: boolean;
  /** Focus is in one of the form's text fields: a save waits for it to be left. */
  typing: boolean;
  /** The newest save of these values failed. */
  failed: boolean;
  /** Try the failed values again. */
  retry: () => void;
}

export function useAutosave({ ref, snapshot, dirty, blocked = false, save }: AutosaveOptions): Autosave {
  const note = useSaveNote();
  const noteKey = useId();
  const [typing, setTyping] = useState(false);
  const [enter, setEnter] = useState(0);
  const [settled, setSettled] = useState(0);
  const [saving, setSaving] = useState(false);
  const usedEnter = useRef(0);
  /** The save that is out: what it sent, and when it is over (it never rejects). */
  const inFlight = useRef<{ snapshot: string; done: Promise<void> } | null>(null);
  const failed = useRef<string | null>(null);
  const latest = useRef({ save, snapshot, dirty, blocked });
  latest.current = { save, snapshot, dirty, blocked };

  // Heard on the document: the form may appear after the hook (a page that loads first).
  useEffect(() => {
    const inside = (target: EventTarget | null) => target instanceof Node && !!ref.current?.contains(target);
    const onIn = (event: FocusEvent) => { if (inside(event.target)) setTyping(isTextField(event.target)); };
    const onOut = (event: FocusEvent) => {
      if (!inside(event.target)) return;
      const next = event.relatedTarget;
      setTyping(inside(next) && isTextField(next));
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !inside(event.target)) return;
      if (isTextField(event.target) && !(event.target instanceof HTMLTextAreaElement)) setEnter((n) => n + 1);
    };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
      document.removeEventListener("keydown", onKey);
    };
  }, [ref]);

  useEffect(() => {
    const entered = enter !== usedEnter.current;
    usedEnter.current = enter;
    // Left (or Enter) with a value that cannot be saved: the head must not keep an earlier "Salvato".
    if (dirty && blocked && (!typing || entered)) note?.refuse(noteKey);
    if (!dirty || blocked || inFlight.current) return;
    if (typing && !entered) return;
    if (failed.current === snapshot) return;
    setSaving(true);
    const job = Promise.resolve().then(() => latest.current.save());
    const done = (note ? note.track(job) : job).then(
      () => { failed.current = null; },
      () => { failed.current = snapshot; },
    ).finally(() => {
      inFlight.current = null;
      setSaving(false);
      // Values changed while the request was out: their turn now.
      setSettled((n) => n + 1);
    });
    inFlight.current = { snapshot, done };
  }, [dirty, blocked, typing, enter, snapshot, settled, note, noteKey]);

  // Fixed, or back to what the server holds: the refusal is no longer true.
  useEffect(() => {
    if (!dirty || !blocked) note?.clear(noteKey);
  }, [dirty, blocked, note, noteKey]);
  useEffect(() => () => note?.clear(noteKey), [note, noteKey]);

  // Leaving the page while a text field still holds an edit: it goes out now, or right after a save
  // that is still out when the values changed since (`dirty` compares with what was saved before it).
  useEffect(() => () => {
    const { dirty: unsaved, blocked: refused, snapshot: values, save: send } = latest.current;
    const out = inFlight.current;
    if (refused || (out ? out.snapshot === values : !unsaved)) return;
    void (out?.done ?? Promise.resolve()).then(send).catch(() => undefined);
  }, []);

  const hasFailed = dirty && failed.current === snapshot;
  useUnsavedChanges({
    unsaved: dirty && (blocked || hasFailed),
    pending: dirty && !blocked && !hasFailed,
  });

  return {
    saving,
    typing,
    failed: hasFailed,
    retry: () => {
      failed.current = null;
      setSettled((n) => n + 1);
    },
  };
}
