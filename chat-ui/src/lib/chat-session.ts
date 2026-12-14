/**
 * The widget's session: the anti-abuse signature (bound to the site's HttpOnly
 * session cookie) and, for a logged-in WordPress user, a wp_rest nonce.
 *
 * Since 0.2.7 the page prints none of this, so page caches can serve one copy
 * to every visitor: the widget asks POST <restUrl>/chat-session when the chat
 * is wanted (the launcher's loadApp: interest, click, "alpharecall:open", a
 * chat left open, a page slot, the invite), never on a plain page view, and
 * reuses the answer until five minutes before it expires.
 *
 * The launcher (assets/js/chat.js) and the app (chat-app.js) each bundle this
 * file, so the state lives on window.AlphaRecallChat: the launcher's request
 * is the one the app awaits. A guest session is also kept in sessionStorage,
 * so the next page of the same tab asks nothing. A logged-in one is not kept:
 * its nonce belongs to the login.
 *
 * Values the page itself carries (chatSig, chatTs, nonce, user) are only used
 * where the REST base has no session route: the alpharecall.com demo, whose
 * restUrl is the API and whose nonce is its own token. A page cached by an
 * older version has them too, and the session route then replaces them.
 */
import { parsePublicChatSignature, publicSignatureNeedsRefresh, publicSignatureRefreshDelayMs } from "@/lib/public-signature";
import { siteStorageScope } from "@/lib/site-scope";

export type ChatSessionUser = {
  wp_user_id: number;
  user_email: string;
  display_name: string;
  avatar_url?: string;
};

export type ChatSession = {
  chatSig: string;
  chatTs: string;
  /** "" for a guest: no X-WP-Nonce header at all (a stale or empty one is a 403 from WordPress). */
  nonce: string;
  user: ChatSessionUser | null;
  /** Seconds the signature is valid from chatTs. */
  ttl: number;
  /** "page": values printed by the page, for a REST base without the session route. */
  source: "endpoint" | "page";
};

export const EMPTY_CHAT_SESSION: ChatSession = { chatSig: "", chatTs: "", nonce: "", user: null, ttl: 3600, source: "endpoint" };

type ChatGlobal = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type SessionState = {
  session?: ChatSession | null;
  pending?: Promise<ChatSession> | null;
  /** The REST base answered without a session route: use the page's values from now on. */
  pageMode?: boolean;
  listeners?: Set<(session: ChatSession) => void>;
};

const STATE_KEY = "__alpharecallSession";
const NONCE_RE = /^[A-Za-z0-9_-]{1,64}$/;

function chatGlobal(): ChatGlobal | null {
  if (typeof window === "undefined") return null;
  const chat = (window as any).AlphaRecallChat; // eslint-disable-line @typescript-eslint/no-explicit-any
  return chat && typeof chat === "object" ? chat : null;
}

function state(chat: ChatGlobal): SessionState {
  if (!chat[STATE_KEY] || typeof chat[STATE_KEY] !== "object") {
    Object.defineProperty(chat, STATE_KEY, { value: {}, configurable: true, enumerable: false, writable: true });
  }
  return chat[STATE_KEY] as SessionState;
}

const restBase = (chat: ChatGlobal) => String(chat.restUrl || "").replace(/\/$/, "");
const pageTtl = (chat: ChatGlobal) => (Number(chat.chatSigTtl) > 0 ? Number(chat.chatSigTtl) : 3600);
const storageKey = () => `alpharecall_chat_session:${siteStorageScope()}`;

/** WordPress marks a logged-in user's pages (body_class, the toolbar); page caches never serve those. */
function loggedInPage(): boolean {
  if (typeof document === "undefined" || !document.body) return false;
  return document.body.classList.contains("logged-in") || !!document.getElementById("wpadminbar");
}

/** The headers every widget request carries: the signature, and X-WP-Nonce only when there is one. */
export function chatSessionHeaders(session: Pick<ChatSession, "chatSig" | "chatTs" | "nonce">): Record<string, string> {
  return {
    ...(session.chatSig ? { "X-AlphaRecall-Signature": session.chatSig } : {}),
    ...(session.chatTs ? { "X-AlphaRecall-Timestamp": session.chatTs } : {}),
    ...(session.nonce ? { "X-WP-Nonce": session.nonce } : {}),
  };
}

export function chatSessionNeedsRefresh(session: ChatSession, nowMs = Date.now()): boolean {
  return publicSignatureNeedsRefresh(session, session.ttl, nowMs);
}

/** Milliseconds until the session should be renewed (0: now). */
export function chatSessionRefreshDelayMs(session: ChatSession, nowMs = Date.now()): number {
  return publicSignatureRefreshDelayMs(session, session.ttl, nowMs);
}

/** The session already obtained on this page, if any (no request). */
export function currentChatSession(): ChatSession | null {
  const chat = chatGlobal();
  return chat ? state(chat).session || null : null;
}

/** Called with every new session (a renewal, a retry after a 403). Returns the unsubscribe. */
export function subscribeChatSession(listener: (session: ChatSession) => void): () => void {
  const chat = chatGlobal();
  if (!chat) return () => undefined;
  const current = state(chat);
  current.listeners ??= new Set();
  current.listeners.add(listener);
  return () => current.listeners?.delete(listener);
}

function readStored(chat: ChatGlobal): ChatSession | null {
  if (loggedInPage()) return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey());
    if (!raw) return null;
    const stored = JSON.parse(raw);
    if (!stored || stored.restUrl !== restBase(chat)) return null;
    const signature = parsePublicChatSignature(stored);
    const ttl = Number(stored.ttl) > 0 ? Number(stored.ttl) : pageTtl(chat);
    if (!signature) return null;
    const session: ChatSession = { ...signature, nonce: "", user: null, ttl, source: "endpoint" };
    return chatSessionNeedsRefresh(session) ? null : session;
  } catch {
    return null;
  }
}

function writeStored(chat: ChatGlobal, session: ChatSession): void {
  try {
    if (session.source !== "endpoint" || session.nonce || session.user) {
      window.sessionStorage.removeItem(storageKey());
      return;
    }
    window.sessionStorage.setItem(storageKey(), JSON.stringify({
      restUrl: restBase(chat), chatSig: session.chatSig, chatTs: session.chatTs, ttl: session.ttl,
    }));
  } catch {
    // Private mode or storage full: the session still lives for this page.
  }
}

function parseUser(value: unknown): ChatSessionUser | null {
  if (!value || typeof value !== "object") return null;
  const user = value as Record<string, unknown>;
  const id = Number(user.wp_user_id);
  if (!Number.isFinite(id) || id <= 0) return null;
  return {
    wp_user_id: id,
    user_email: typeof user.user_email === "string" ? user.user_email : "",
    display_name: typeof user.display_name === "string" ? user.display_name : "",
    ...(typeof user.avatar_url === "string" ? { avatar_url: user.avatar_url } : {}),
  };
}

class MissingSessionRoute extends Error {}

/**
 * A REST base on another origin than the page (the alpharecall.com demo, whose
 * base is the API): it has no session route and its cookie could not be ours.
 */
function restBaseIsCrossOrigin(chat: ChatGlobal): boolean {
  try {
    return new URL(restBase(chat), window.location.href).origin !== window.location.origin;
  } catch {
    return false;
  }
}

async function fromEndpoint(chat: ChatGlobal): Promise<ChatSession> {
  // A network error is thrown as is: an ordinary failure the caller retries,
  // never a reason to fall back to values an old cached page printed.
  const response = await fetch(`${restBase(chat)}/chat-session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: "{}",
    credentials: "same-origin",
    cache: "no-store",
  });
  // Only a site without the route (a fixture, a REST base that is not the plugin's) uses the page's values.
  if (response.status === 404 || response.status === 405) {
    throw new MissingSessionRoute(`chat-session ${response.status}`);
  }
  if (!response.ok || response.status === 204) throw new Error(`Chat session refused (${response.status})`);
  const body = await response.json().catch(() => null);
  const signature = parsePublicChatSignature(body);
  if (!signature) throw new Error("chat-session answered without a session");
  const nonce = typeof body.nonce === "string" && NONCE_RE.test(body.nonce) ? body.nonce : "";
  const ttl = Number(body.expiresIn) > 0 ? Number(body.expiresIn) : pageTtl(chat);
  return { ...signature, nonce, user: parseUser(body.user), ttl, source: "endpoint" };
}

/** The values the page printed (the demo), renewed through GET /chat-signature as before 0.2.7. */
async function fromPage(chat: ChatGlobal, force: boolean): Promise<ChatSession> {
  const nonce = typeof chat.nonce === "string" ? chat.nonce : "";
  const base: ChatSession = {
    chatSig: typeof chat.chatSig === "string" ? chat.chatSig : "",
    chatTs: /^\d+$/.test(String(chat.chatTs ?? "")) ? String(chat.chatTs) : "",
    nonce,
    user: parseUser(chat.user),
    ttl: pageTtl(chat),
    source: "page",
  };
  const current = state(chat).session;
  const known = current && current.source === "page" ? current : base;
  if (known.chatSig && !force && !chatSessionNeedsRefresh(known)) return known;
  if (!known.chatSig && !base.chatSig) throw new Error("Chat session unavailable");
  const response = await fetch(`${restBase(chat)}/chat-signature`, {
    method: "GET",
    headers: chatSessionHeaders(known),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Chat signature refused (${response.status})`);
  const signature = parsePublicChatSignature(await response.json().catch(() => null));
  if (!signature) throw new Error("Invalid chat signature response");
  return { ...known, ...signature };
}

/**
 * The current session, fetched when there is none or it is due for renewal.
 * `force` asks again even for a fresh one (after a 403). Concurrent callers
 * share one request.
 */
export function loadChatSession(options: { force?: boolean } = {}): Promise<ChatSession> {
  const chat = chatGlobal();
  if (!chat || !restBase(chat)) return Promise.reject(new Error("AlphaRecall: chat not configured"));
  const current = state(chat);
  if (current.pending) return current.pending;
  if (!options.force && current.session && !chatSessionNeedsRefresh(current.session)) {
    return Promise.resolve(current.session);
  }
  if (!options.force && !current.pageMode && !current.session) {
    const stored = readStored(chat);
    if (stored) {
      current.session = stored;
      return Promise.resolve(stored);
    }
  }
  const force = !!options.force;
  const pending = (async () => {
    let next: ChatSession;
    if (!current.pageMode && restBaseIsCrossOrigin(chat) && chat.chatSig) current.pageMode = true;
    if (current.pageMode) {
      next = await fromPage(chat, force);
    } else {
      try {
        next = await fromEndpoint(chat);
      } catch (error) {
        if (!(error instanceof MissingSessionRoute) || !chat.chatSig) throw error;
        current.pageMode = true;
        next = await fromPage(chat, false);
      }
    }
    current.session = next;
    writeStored(chat, next);
    current.listeners?.forEach((listener) => {
      try { listener(next); } catch { /* a listener's error is its own */ }
    });
    return next;
  })();
  current.pending = pending;
  const clear = () => { if (current.pending === pending) current.pending = null; };
  pending.then(clear, clear);
  return pending;
}

/** Start the session alongside the app (the launcher). Errors wait for the app, which asks again. */
export function prefetchChatSession(): void {
  loadChatSession().catch(() => undefined);
}

/**
 * fetch() with the session's headers, asked again once with a new session
 * when the site answers 403: a page cached before 0.2.7, a session cookie the
 * browser dropped, a signature that expired while the tab slept.
 */
export async function fetchWithChatSession(
  input: string,
  build: (session: ChatSession) => RequestInit,
  fetcher: (input: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
): Promise<Response> {
  const session = await loadChatSession();
  const response = await fetcher(input, build(session));
  if (response.status !== 403) return response;
  let renewed: ChatSession;
  try {
    renewed = await loadChatSession({ force: true });
  } catch {
    return response;
  }
  return fetcher(input, build(renewed));
}
