import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { savedChatOpen, startLauncher } from "@/launcher/launcher";
import { activityKey, chatStateKey } from "@/lib/storage-expiry";

/**
 * Kanban xx35yraqlmko: the copy of the chat kept in the visitor's browser expires within 90 days. The launcher
 * runs on every page view (the app only when the chat is wanted), so the expiry runs there too: a page the
 * visitor only reads still drops what is older than the site's retention, and an expired "left open" never
 * reopens an empty chat.
 */
const DAY = 86_400_000;

function setup(config: Record<string, unknown> = {}) {
  (window as any).AlphaRecallChat = { restUrl: "https://site.test/wp-json/alpharecall/v1", streamUrl: "", config: { motionStyle: "none", ...config } };
  const root = document.createElement("div");
  root.id = "alpharecall-chat-root";
  document.body.appendChild(root);
  return root;
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  localStorage.clear();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => {
  delete (window as any).AlphaRecallChat;
  localStorage.clear();
});

describe("launcher expires the browser copy on every page view", () => {
  it("drops a chat older than 90 days and does not reopen it", () => {
    const old = Date.now() - 91 * DAY;
    localStorage.setItem(activityKey(), String(old));
    localStorage.setItem(chatStateKey(), JSON.stringify({ open: true, conversationId: 42, at: old }));
    setup();
    expect(startLauncher()).not.toBeNull();
    expect(localStorage.getItem(chatStateKey())).toBeNull();
    expect(localStorage.getItem(activityKey())).toBeNull();
    expect(savedChatOpen()).toBe(false);
  });

  it("follows a shorter retention of the site", () => {
    const old = Date.now() - 8 * DAY;
    localStorage.setItem(activityKey(), String(Date.now() - DAY));
    localStorage.setItem(chatStateKey(), JSON.stringify({ open: false, conversationId: 7, at: old }));
    setup({ storageRetentionDays: 7 });
    startLauncher();
    expect(localStorage.getItem(chatStateKey())).toBeNull();
  });

  it("keeps a recent chat", () => {
    const recent = Date.now() - 10 * DAY;
    localStorage.setItem(activityKey(), String(recent));
    localStorage.setItem(chatStateKey(), JSON.stringify({ open: false, conversationId: 7, at: recent }));
    setup();
    startLauncher();
    expect(JSON.parse(localStorage.getItem(chatStateKey()) || "null")).toMatchObject({ conversationId: 7, at: recent });
  });
});
