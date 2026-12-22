// The satisfaction question after a resolved case (inbox tools, every paid plan). The chat's
// poll brings it with the conversation's state (app/csat.py visitor_state); app.tsx owns the
// visitor token and the signature, so it registers the sender; the card knows only the answer.
import { useSyncExternalStore } from "react";
import { folderKey } from "@/lib/storage-expiry";

export type VisitorCsat = { id: number; question: string; score: number | null; comment: string };
export type CsatAnswer = { score?: number; comment?: string };
export type CsatResult = { ok: true; csat: VisitorCsat | null } | { ok: false; status: number };
export type CsatSender = (answer: CsatAnswer) => Promise<CsatResult>;

const dismissedKey = () => folderKey("alpharecall_csat_dismissed");

let held: { conversationId: number; csat: VisitorCsat } | null = null;
let sender: CsatSender | null = null;
/** Questions answered on this page: they stay, as a thank-you, until the page goes. */
const answeredHere = new Set<number>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const snapshot = () => held;

/** What the server sent for a question, or null for anything else. */
export function readCsat(value: unknown): VisitorCsat | null {
  const raw = value as Partial<VisitorCsat> | null;
  if (!raw || typeof raw !== "object") return null;
  const id = Number(raw.id);
  const question = typeof raw.question === "string" ? raw.question.trim() : "";
  if (!Number.isSafeInteger(id) || id <= 0 || !question) return null;
  const score = Number(raw.score);
  return {
    id, question,
    score: Number.isInteger(score) && score >= 1 && score <= 5 ? score : null,
    comment: typeof raw.comment === "string" ? raw.comment : "",
  };
}

function dismissedIds(): number[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(dismissedKey()) || "[]");
    return Array.isArray(stored) ? stored.filter((id) => Number.isSafeInteger(id)) : [];
  } catch {
    return [];
  }
}

/** The poll's answer for the open conversation: its question, or none. */
export function setVisitorCsat(conversationId: number, value: unknown): void {
  const csat = readCsat(value);
  // Shown once: a question answered on an earlier visit does not come back, one put away stays away.
  const shown = !!csat && !dismissedIds().includes(csat.id) && (csat.score === null || answeredHere.has(csat.id));
  const next = csat && shown ? { conversationId, csat } : null;
  if (!next && !held) return;
  if (next && held && held.conversationId === conversationId && held.csat.id === next.csat.id && held.csat.score === next.csat.score
    && held.csat.comment === next.csat.comment && held.csat.question === next.csat.question) return;
  held = next;
  notify();
}

/** Another conversation (or none) is open: the question of the one before goes. */
export function clearVisitorCsat(conversationId: number | null): void {
  if (!held || held.conversationId === conversationId) return;
  held = null;
  notify();
}

/** "Non ora": this question is not shown again in this browser. */
export function dismissCsat(id: number): void {
  try {
    window.localStorage.setItem(dismissedKey(), JSON.stringify([...dismissedIds().filter((item) => item !== id), id].slice(-20)));
  } catch {
    // Private mode: it goes for this visit only.
  }
  if (held?.csat.id === id) {
    held = null;
    notify();
  }
}

/** The question to show in the open conversation, if any. */
export function useVisitorCsat(): VisitorCsat | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot)?.csat ?? null;
}

export function registerCsatSender(next: CsatSender | null) {
  sender = next;
  return () => {
    if (sender === next) sender = null;
  };
}

export async function sendCsat(answer: CsatAnswer): Promise<CsatResult> {
  if (!sender) return { ok: false, status: 0 };
  const result = await sender(answer);
  if (result.ok && held) {
    answeredHere.add(held.csat.id);
    const csat = result.csat ?? { ...held.csat, ...(answer.score ? { score: answer.score } : {}), ...(typeof answer.comment === "string" ? { comment: answer.comment } : {}) };
    held = { conversationId: held.conversationId, csat };
    notify();
  }
  return result;
}

/** Tests: forget the question and the sender. */
export function resetCsat(): void {
  held = null;
  sender = null;
  answeredHere.clear();
  notify();
}
