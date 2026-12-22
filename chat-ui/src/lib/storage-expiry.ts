/**
 * What the widget keeps in the visitor's browser expires with the chats on the server.
 *
 * The server deletes a visitor conversation once its last activity (last message) is
 * older than the site's retention ("Conservazione" of conversations, at most 90 days;
 * app/conversation_retention.py). The browser copy follows the same sliding rule:
 *
 * - each saved chat state (one per stateScope, so the alpharecall.com demo has its own)
 *   carries `at`, the time of the last message sent in it; past the limit the state
 *   (open flag + conversation pointer) and its presence flag are removed;
 * - the visitor's identity (anonymous device ID, visitor token, name, pre-chat consent
 *   gate) shares one stamp per site, moved by every message, by a new device ID and by
 *   a new token; past the limit all of it goes, together with every saved chat state.
 *
 * Only a sent message moves the clocks, as only a message moves the server's: opening
 * or closing the panel does not, so the browser never keeps a pointer longer than the
 * server keeps the chat. Values saved before this existed have no stamp: they are
 * stamped on the first load, not wiped.
 */
import { deviceIdStorageKey, sitePath, siteStorageScope } from "@/lib/site-scope";

export const WIDGET_STORAGE_MAX_DAYS = 90;
const DAY_MS = 86_400_000;

// The site, not only the host: a WordPress in a folder keeps its own keys (lib/site-scope, S092).
const host = () => siteStorageScope();

export const stateScope = (): string => {
  if (typeof window === "undefined") return "";
  return String((window as any).AlphaRecallChat?.config?.stateScope || "").trim();
};

const chatStatePrefix = () => `alpharecall_chat_state:${host()}`;

/** config.stateScope keeps a second widget on the same host (the demo) on its own state. */
export const chatStateKey = (): string => {
  if (typeof window === "undefined") return "alpharecall_chat_state:server";
  const scope = stateScope();
  return `${chatStatePrefix()}${scope ? `:${scope}` : ""}`;
};

export const activityKey = () => `alpharecall_activity:${host()}`;

/** A key that named no site: as it was on a root install, with the site added in a folder (S092). */
export const folderKey = (key: string) => (sitePath() ? `${key}:${host()}` : key);

export const visitorTokenKey = () => `alpharecall_visitor_token:${host()}`;
export const visitorNameKey = () => `alpharecall_visitor_name:${host()}`;
export const preChatGateKey = () => `alpharecall_prechat_gate:${host()}`;

/** Every key that names or identifies the visitor on this site. */
const identityKeys = () => [deviceIdStorageKey(), visitorTokenKey(), visitorNameKey(), preChatGateKey()];

const presenceKey = (conversationId: unknown) => `alpharecall_left:${host()}:${conversationId}`;

/** The site's conversation retention in days: 1..90, anything else (unset, "Per sempre") 90. */
export function widgetRetentionDays(value: unknown): number {
  const days = typeof value === "string" && value.trim() === "" ? NaN : Number(value);
  if (!Number.isFinite(days) || days < 1) return WIDGET_STORAGE_MAX_DAYS;
  return Math.min(WIDGET_STORAGE_MAX_DAYS, Math.floor(days));
}

const storage = (): Storage | null => {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
};

const readStamp = (store: Storage, key: string): number | null => {
  const at = Number(store.getItem(key));
  return Number.isFinite(at) && at > 0 ? at : null;
};

const parseState = (raw: string | null): Record<string, unknown> | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const isChatStateKey = (key: string) => {
  const prefix = chatStatePrefix();
  return key === prefix || key.startsWith(`${prefix}:`);
};

const allKeys = (store: Storage): string[] => {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (key) keys.push(key);
  }
  return keys;
};

/** A message was sent: the visitor's identity and this scope's chat are fresh again. */
export function touchWidgetActivity(now = Date.now()): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(activityKey(), String(now));
    const key = chatStateKey();
    const state = parseState(store.getItem(key));
    if (state) store.setItem(key, JSON.stringify({ ...state, at: now }));
  } catch { /* storage full or blocked: nothing kept, nothing to expire */ }
}

/** A new device ID or visitor token was stored: the identity stamp starts (again) now. */
export function touchWidgetIdentity(now = Date.now()): void {
  const store = storage();
  if (!store) return;
  try { store.setItem(activityKey(), String(now)); } catch { /* see touchWidgetActivity */ }
}

/**
 * The chat state to save, keeping its stamp: a new conversation starts its clock now,
 * the same one keeps the time of its last message.
 */
export function stampedChatState(
  state: { open: boolean; conversationId: number | null },
  now = Date.now(),
): { open: boolean; conversationId: number | null; at: number } {
  const store = storage();
  let previous: Record<string, unknown> | null = null;
  try { previous = store ? parseState(store.getItem(chatStateKey())) : null; } catch { previous = null; }
  const previousAt = Number(previous?.at);
  const previousId = previous?.conversationId == null ? null : Number(previous.conversationId);
  const sameConversation = previous !== null && previousId === state.conversationId;
  const at = sameConversation && Number.isFinite(previousAt) && previousAt > 0 ? previousAt : now;
  return { ...state, at };
}

/**
 * Run once when the widget boots, before anything reads storage. Returns what it removed.
 */
export function expireWidgetStorage(retentionDays: unknown, now = Date.now()): string[] {
  const store = storage();
  if (!store) return [];
  const limit = widgetRetentionDays(retentionDays) * DAY_MS;
  const expired = (at: number) => now - at > limit;
  const removed: string[] = [];
  const remove = (key: string) => {
    if (store.getItem(key) === null) return;
    store.removeItem(key);
    removed.push(key);
  };
  try {
    const keys = allKeys(store);
    const identityAt = readStamp(store, activityKey());
    if (identityAt !== null && expired(identityAt)) {
      identityKeys().forEach(remove);
      const presencePrefix = `alpharecall_left:${host()}:`;
      keys.filter((key) => key.startsWith(presencePrefix) || isChatStateKey(key)).forEach(remove);
      remove(activityKey());
      return removed;
    }
    const hasIdentity = identityKeys().some((key) => store.getItem(key) !== null);
    if (identityAt === null && hasIdentity) store.setItem(activityKey(), String(now));

    for (const key of keys.filter(isChatStateKey)) {
      const raw = store.getItem(key);
      const state = parseState(raw);
      if (!state) {
        remove(key);
        continue;
      }
      const at = Number(state.at);
      if (!Number.isFinite(at) || at <= 0) {
        store.setItem(key, JSON.stringify({ ...state, at: now }));
      } else if (expired(at)) {
        remove(key);
        if (state.conversationId != null) remove(presenceKey(state.conversationId));
      }
    }
  } catch { /* blocked storage: the widget runs on memory only */ }
  return removed;
}
