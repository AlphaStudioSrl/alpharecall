/**
 * Opening the chat from a case e-mail (?alpharecall_case=<token>).
 *
 * Before the app's first render (main.tsx) the token is exchanged at
 * POST /visitor/case-link for the conversation and its visitor, which are
 * written where the app reads its state at start: the chat opens on that
 * conversation as if it had been left open. A link that is wrong or too old
 * opens the chat with one plain sentence instead (caseLinkNotice). Either way
 * the token leaves the address bar, so a reload or a copied address does not
 * carry it.
 */
import { CASE_LINK_PARAM, caseLinkParam, caseLinkTokenValid } from "@/lib/case-link-token";
import { chatSessionHeaders, fetchWithChatSession } from "@/lib/chat-session";
import { setGatedItem } from "@/lib/consent-storage";
import { restEndpoint } from "@/lib/rest-url";
import { chatStateKey, stampedChatState } from "@/lib/storage-expiry";
import { storedVisitorToken, storeVisitorToken } from "@/hooks/use-visitor-identity";
import { widgetBoot } from "@/lib/widget-boot";

export type CaseLinkProblem = "invalid" | "expired" | "used" | "failed";
export type CaseLinkResult = { ok: true; threadId: number } | { ok: false; problem: CaseLinkProblem };

/** The app waits this long for the exchange before it draws without it. */
export const CASE_LINK_TIMEOUT_MS = 8000;

let notice: CaseLinkProblem | null = null;
const listeners = new Set<() => void>();
const setNotice = (value: CaseLinkProblem | null) => {
  notice = value;
  listeners.forEach((listener) => listener());
};
/** Why the e-mail's link did not open its conversation; null when it did, or when there was no link. */
export const caseLinkNotice = (): CaseLinkProblem | null => notice;
export const subscribeCaseLinkNotice = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
/** The visitor wrote a message: the sentence has done its work. */
export const clearCaseLinkNotice = (): void => { if (notice) setNotice(null); };

function dropParam(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CASE_LINK_PARAM)) return;
    url.searchParams.delete(CASE_LINK_PARAM);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // An address that cannot be rewritten keeps the token; the exchange still ran once.
  }
}

async function exchange(restBase: string, token: string): Promise<CaseLinkResult> {
  if (!caseLinkTokenValid(token)) return { ok: false, problem: "invalid" };
  // The visitor this browser already is. With the conversation's own, the server changes
  // nothing; with another or none, it moves the conversation to this browser under a new
  // visitor token, and the browser that had it before starts over at its next message.
  const held = storedVisitorToken();
  const body = JSON.stringify(held ? { token, visitor_token: held } : { token });
  let response: Response;
  try {
    response = await fetchWithChatSession(restEndpoint(restBase, "/visitor/case-link"), (session) => ({
      method: "POST",
      headers: { "Content-Type": "application/json", ...chatSessionHeaders(session) },
      body,
    }));
  } catch {
    return { ok: false, problem: "failed" };
  }
  if (response.status === 410) {
    const refused = await response.json().catch(() => null);
    return { ok: false, problem: refused?.code === "case_link_used" ? "used" : "expired" };
  }
  if (response.status === 404 || response.status === 400) return { ok: false, problem: "invalid" };
  if (!response.ok) return { ok: false, problem: "failed" };
  const data = await response.json().catch(() => null);
  const threadId = Number(data?.thread_id);
  const visitorToken = typeof data?.visitor_token === "string" ? data.visitor_token : "";
  if (!Number.isInteger(threadId) || threadId <= 0 || !visitorToken) return { ok: false, problem: "failed" };
  // The conversation belongs to the visitor of the case: this browser becomes that visitor.
  storeVisitorToken(visitorToken);
  setGatedItem(chatStateKey(), JSON.stringify(stampedChatState({ open: true, conversationId: threadId })), { strictlyNecessary: true });
  return { ok: true, threadId };
}

/**
 * Run once before the app renders. Resolves to null when the page was not
 * opened from a case e-mail; never rejects, and never waits past the timeout.
 */
export async function openCaseLink(restBase: string, timeoutMs = CASE_LINK_TIMEOUT_MS): Promise<CaseLinkResult | null> {
  const token = caseLinkParam();
  if (token === null) return null;
  dropParam();
  // The chat opens either way: on the conversation, or on the sentence that says why not.
  const boot = widgetBoot();
  boot.open = true;
  boot.openedBy = "launcher";
  boot.trigger = null;
  const late = new Promise<CaseLinkResult>((resolve) => {
    window.setTimeout(() => resolve({ ok: false, problem: "failed" }), timeoutMs);
  });
  const result = await Promise.race([exchange(restBase, token), late]);
  setNotice("problem" in result ? result.problem : null);
  return result;
}
