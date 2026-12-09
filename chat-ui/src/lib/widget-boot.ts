/**
 * What the page's launcher (src/launcher, assets/js/chat.js) hands to the app
 * (assets/js/chat-app.js) it loads: window.AlphaRecallChat.boot. The launcher
 * writes it until the app sets `mounted`; from then on the app's own launcher
 * and its "alpharecall:open" listener answer the visitor.
 */
export type WidgetBoot = {
  /** The visitor asked for the chat (launcher click, "alpharecall:open") before the app was ready. */
  open?: boolean;
  /** Who asked: the launcher button, or the page ("alpharecall:open", replayed to the app's listener). */
  openedBy?: "launcher" | "page";
  /** The page element that sent "alpharecall:open": focus returns there when the chat closes. */
  trigger?: HTMLElement | null;
  /** Keyboard focus was on the launcher the app is replacing. */
  focusLauncher?: boolean;
  /** The launcher already made its first gesture (useLauncherMotion `played`). */
  motionPlayed?: boolean;
  /** Si apre has opened into its label on this page view (src/launcher). */
  peekPlayed?: boolean;
  /** performance.now() when the launcher started: the invite's delay counts from there. */
  startedAt?: number;
  /** Set by the app once it answers open requests itself. */
  mounted?: boolean;
};

export function widgetBoot(): WidgetBoot {
  if (typeof window === "undefined") return {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chat = (window as any).AlphaRecallChat;
  if (!chat || typeof chat !== "object") return {};
  if (!chat.boot || typeof chat.boot !== "object") chat.boot = {};
  return chat.boot as WidgetBoot;
}

/** Milliseconds since the launcher started (0 when the app was loaded without it). */
export function bootElapsedMs(boot: WidgetBoot = widgetBoot()): number {
  if (typeof boot.startedAt !== "number" || typeof performance === "undefined") return 0;
  return Math.max(0, performance.now() - boot.startedAt);
}
