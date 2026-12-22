/**
 * Inbox tools of every paid plan: the site's saved replies, tags and satisfaction settings
 * (one copy for the whole dashboard: the list filters by tag while the open conversation adds
 * one), and what one conversation carries (its tags, the customer's answer, the values a saved
 * reply's placeholders take).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { ApiRequestError, apiFetch, errorText } from "@/admin/lib/api";
import type {
  ConversationTag, CsatSettings, CsatStats, InboxToolsState, SavedReply, ThreadTools,
} from "@/admin/components/conversations/inbox-tools-model";

/* ---------- the site's lists: one store ---------- */

let held: InboxToolsState | null = null;
let asked = false;
/** The last read of the lists failed: the settings page offers to try again. */
let failedLoad = false;
const listeners = new Set<() => void>();

function publish(next: InboxToolsState | null): void {
  held = next;
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const snapshot = () => held;
const failedSnapshot = () => failedLoad;

function markFailed(next: boolean): void {
  if (failedLoad === next) return;
  failedLoad = next;
  listeners.forEach((listener) => listener());
}

async function loadState(): Promise<void> {
  markFailed(false);
  try {
    const state = await apiFetch<InboxToolsState>("/inbox-tools", { cache: "reload" });
    if (!state || typeof state.available !== "boolean") throw new Error("inbox tools: unexpected answer");
    publish(state);
  } catch {
    // Messaggi works without its tools: an older API has no such route. Asked again at the next visit.
    asked = false;
    markFailed(true);
  }
}

/** The server's own sentence for a refused name or a full list (Italian), else what did not happen. */
function failureText(error: unknown, action: string): string {
  if (error instanceof ApiRequestError && [403, 409, 422].includes(error.status) && error.message) return error.message;
  return errorText(error, action);
}

const byName = <T extends { name: string }>(items: T[]) => [...items].sort((a, b) => a.name.localeCompare(b.name, "it", { sensitivity: "base" }));

export type InboxToolsBusy = "reply" | "tag" | "csat";

export function useInboxTools() {
  const { t } = useApp();
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);
  const failed = useSyncExternalStore(subscribe, failedSnapshot, failedSnapshot);
  const [busy, setBusy] = useState<InboxToolsBusy | null>(null);

  useEffect(() => {
    if (asked) return;
    asked = true;
    void loadState();
  }, []);

  const write = useCallback(async <T,>(kind: InboxToolsBusy, path: string, method: string, body: unknown, failed: string): Promise<T | null> => {
    setBusy(kind);
    try {
      return await apiFetch<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (error) {
      toast.error(failureText(error, failed));
      return null;
    } finally {
      setBusy(null);
    }
  }, []);

  const saveReply = useCallback(async (reply: { id?: number; name: string; body: string }): Promise<boolean> => {
    const res = await write<{ saved_reply?: SavedReply }>(
      "reply", reply.id ? `/inbox-tools/saved-replies/${reply.id}` : "/inbox-tools/saved-replies", reply.id ? "PUT" : "POST",
      { name: reply.name, body: reply.body }, t("inboxPage.replies.saveFailed"));
    const saved = res?.saved_reply;
    if (!saved || !held) return false;
    publish({ ...held, saved_replies: byName([...held.saved_replies.filter((item) => item.id !== saved.id), saved]) });
    return true;
  }, [write, t]);

  const deleteReply = useCallback(async (id: number): Promise<boolean> => {
    const res = await write<{ deleted?: boolean }>("reply", `/inbox-tools/saved-replies/${id}`, "DELETE", undefined, t("inboxPage.replies.deleteFailed"));
    if (!res || !held) return false;
    publish({ ...held, saved_replies: held.saved_replies.filter((item) => item.id !== id) });
    return true;
  }, [write, t]);

  const renameTag = useCallback(async (id: number, name: string): Promise<boolean> => {
    const res = await write<{ tag?: ConversationTag }>("tag", `/inbox-tools/tags/${id}`, "PUT", { name }, t("inboxPage.tags.saveFailed"));
    const tag = res?.tag;
    if (!tag || !held) return false;
    publish({ ...held, tags: byName(held.tags.map((item) => item.id === id ? { ...item, ...tag } : item)) });
    return true;
  }, [write, t]);

  const createTag = useCallback(async (name: string): Promise<boolean> => {
    const res = await write<{ tag?: ConversationTag }>("tag", "/inbox-tools/tags", "POST", { name }, t("inboxPage.tags.saveFailed"));
    const tag = res?.tag;
    if (!tag || !held) return false;
    publish({ ...held, tags: byName([...held.tags.filter((item) => item.id !== tag.id), { conversations: 0, ...tag }]) });
    return true;
  }, [write, t]);

  const deleteTag = useCallback(async (id: number): Promise<boolean> => {
    const res = await write<{ deleted?: boolean }>("tag", `/inbox-tools/tags/${id}`, "DELETE", undefined, t("inboxPage.tags.deleteFailed"));
    if (!res || !held) return false;
    publish({ ...held, tags: held.tags.filter((item) => item.id !== id) });
    return true;
  }, [write, t]);

  const saveCsat = useCallback(async (settings: { enabled: boolean; question: string }): Promise<boolean> => {
    const res = await write<{ csat?: CsatSettings }>("csat", "/inbox-tools/csat-settings", "PUT", settings, t("inboxPage.csat.saveFailed"));
    if (!res?.csat || !held) return false;
    publish({ ...held, csat: res.csat });
    return true;
  }, [write, t]);

  return { state, failed, busy, saveReply, deleteReply, createTag, renameTag, deleteTag, saveCsat, reload: loadState };
}

/** A conversation gained or lost a tag: the site's list learns a new name and the new counts. */
function noteThreadTags(before: ConversationTag[], after: ConversationTag[]): void {
  if (!held) return;
  const was = new Set(before.map((tag) => tag.id));
  const now = new Set(after.map((tag) => tag.id));
  let tags = held.tags.map((tag) => {
    const delta = (now.has(tag.id) ? 1 : 0) - (was.has(tag.id) ? 1 : 0);
    return delta ? { ...tag, conversations: Math.max(0, (tag.conversations ?? 0) + delta) } : tag;
  });
  for (const tag of after) {
    if (!tags.some((item) => item.id === tag.id)) tags = [...tags, { ...tag, conversations: 1 }];
  }
  publish({ ...held, tags: byName(tags) });
}

/* ---------- one conversation ---------- */

export function useThreadTools(threadId: number | null, refreshKey: string, enabled: boolean) {
  const { t } = useApp();
  const [kept, setKept] = useState<{ threadId: number | null; data: ThreadTools | null }>({ threadId: null, data: null });
  const keptRef = useRef(kept);
  keptRef.current = kept;
  const [busy, setBusy] = useState(false);
  const run = useRef(0);

  const load = useCallback(async () => {
    if (threadId === null || !enabled) return;
    const mine = ++run.current;
    try {
      const data = await apiFetch<ThreadTools>(`/inbox-tools/threads/${threadId}`, { cache: "reload" });
      if (run.current === mine && data && Array.isArray(data.tags)) setKept({ threadId, data });
    } catch {
      // The conversation reads fine without its tags: the next refresh asks again.
    }
  }, [threadId, enabled]);

  useEffect(() => {
    void load();
    return () => { run.current += 1; };
  }, [load, refreshKey]);

  const data = kept.threadId === threadId ? kept.data : null;

  const change = useCallback(async (path: string, method: string, body: unknown, failed: string): Promise<ConversationTag[] | null> => {
    if (threadId === null) return null;
    const target = threadId;
    setBusy(true);
    try {
      const res = await apiFetch<{ tags?: ConversationTag[] }>(`/inbox-tools/threads/${target}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      const tags = res?.tags;
      if (!Array.isArray(tags)) return null;
      const before = keptRef.current.threadId === target ? keptRef.current.data?.tags : undefined;
      if (before) noteThreadTags(before, tags);
      setKept((current) => current.threadId !== target || !current.data ? current : { threadId: target, data: { ...current.data, tags } });
      echoThreadTags(target, tags);
      return tags;
    } catch (error) {
      toast.error(failureText(error, failed));
      return null;
    } finally {
      setBusy(false);
    }
  }, [threadId]);

  /** An existing tag by id, or a name: the server makes the tag when the site has none so called. */
  const addTag = useCallback((tag: { id: number } | { name: string }) =>
    change("/tags", "POST", "id" in tag ? { tag_id: tag.id } : { name: tag.name }, t("inboxPage.tags.addFailed")), [change, t]);
  const removeTag = useCallback((id: number) => change(`/tags/${id}`, "DELETE", undefined, t("inboxPage.tags.removeFailed")), [change, t]);

  return { data, busy, addTag, removeTag };
}

/* ---------- the number in Statistiche ---------- */

export function useCsatStats(days: number): CsatStats | null {
  const [kept, setKept] = useState<{ days: number; stats: CsatStats } | null>(null);
  useEffect(() => {
    let alive = true;
    apiFetch<CsatStats>(`/inbox-tools/csat-stats?days=${days}`)
      .then((stats) => { if (alive && stats && typeof stats.available === "boolean") setKept({ days, stats }); })
      .catch(() => { /* Statistiche reads fine without it. */ });
    return () => { alive = false; };
  }, [days]);
  return kept?.days === days ? kept.stats : null;
}

/* ---------- the manager dialog, opened from the composer, the thread's tags and the list ---------- */

export type ManagerTab = "replies" | "tags";
let managerTab: ManagerTab | null = null;
const managerListeners = new Set<() => void>();
const managerSubscribe = (listener: () => void) => {
  managerListeners.add(listener);
  return () => { managerListeners.delete(listener); };
};
const managerSnapshot = () => managerTab;

export function openInboxToolsManager(tab: ManagerTab | null): void {
  managerTab = tab;
  managerListeners.forEach((listener) => listener());
}

/** The tab the manager is open on, or null while it is closed. */
export function useInboxToolsManager(): ManagerTab | null {
  return useSyncExternalStore(managerSubscribe, managerSnapshot, managerSnapshot);
}

/* ---------- a conversation's tags in the list, the moment they change ---------- */

/** How long a change made here stands in for the list's row: a little more than the list's poll. */
const TAG_ECHO_MS = 15_000;
const tagEchoes = new Map<number, { tags: ConversationTag[]; at: number }>();
const echoListeners = new Set<() => void>();
let echoVersion = 0;
const echoSubscribe = (listener: () => void) => {
  echoListeners.add(listener);
  return () => { echoListeners.delete(listener); };
};
const echoSnapshot = () => echoVersion;

export function echoThreadTags(threadId: number, tags: ConversationTag[]): void {
  tagEchoes.set(threadId, { tags, at: Date.now() });
  echoVersion += 1;
  echoListeners.forEach((listener) => listener());
}

/** The tags to draw on a list row: the ones just set in the open conversation, until the list reads them itself. */
export function useRowTags(threadId: number, fromList: ConversationTag[] | undefined): ConversationTag[] {
  useSyncExternalStore(echoSubscribe, echoSnapshot, echoSnapshot);
  const echo = tagEchoes.get(threadId);
  if (echo && Date.now() - echo.at < TAG_ECHO_MS) return echo.tags;
  return fromList ?? [];
}
