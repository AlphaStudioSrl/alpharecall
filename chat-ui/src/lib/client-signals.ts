/**
 * How a message was written, for the spam shield (app/spam_shield.browser_signal on the API):
 * keys pressed and whether text was pasted since the last message, whether the pointer was ever
 * used on the page, and the time since the page loaded. A person types or at least clicks into
 * the box; a script pastes a whole message seconds after load with neither. Only counts and
 * booleans leave the browser, never what was typed.
 */

export interface ClientSignals {
  keys: number;
  pasted: boolean;
  since_load_ms: number;
  pointer: boolean;
}

const MAX_KEYS = 100_000;
const MAX_MS = 86_400_000;

let started = false;
let keys = 0;
let pasted = false;
let pointer = false;

function onKey() {
  if (keys < MAX_KEYS) keys += 1;
}
function onPaste() {
  pasted = true;
}
function onPointer() {
  pointer = true;
}

/** Start listening (once per page; the app calls it when it boots). */
export function startClientSignals(): void {
  if (started || typeof document === "undefined") return;
  started = true;
  const opts = { capture: true, passive: true } as const;
  document.addEventListener("keydown", onKey, opts);
  document.addEventListener("paste", onPaste, opts);
  document.addEventListener("pointerdown", onPointer, opts);
  document.addEventListener("touchstart", onPointer, opts);
}

/** The signals of the message being sent; keys and paste start over for the next one. */
export function takeClientSignals(): ClientSignals {
  const now = typeof performance !== "undefined" ? performance.now() : 0;
  const signals: ClientSignals = {
    keys,
    pasted,
    since_load_ms: Math.max(0, Math.min(MAX_MS, Math.round(now))),
    pointer,
  };
  keys = 0;
  pasted = false;
  return signals;
}

export function resetClientSignalsForTest(): void {
  if (started && typeof document !== "undefined") {
    const opts = { capture: true } as const;
    document.removeEventListener("keydown", onKey, opts);
    document.removeEventListener("paste", onPaste, opts);
    document.removeEventListener("pointerdown", onPointer, opts);
    document.removeEventListener("touchstart", onPointer, opts);
  }
  started = false;
  keys = 0;
  pasted = false;
  pointer = false;
}
