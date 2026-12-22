"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import { MAX_STARTER_QUESTIONS } from "@/lib/starter-questions";
import { XIcon } from "lucide-react";
import { MessageThreadFull } from "@/components/tambo/message-thread-full";
import { ChatRuntimeProvider, useChatRuntime, type SendPermission } from "@/runtime";
import { cn } from "@/lib/utils";
import { FollowupsProvider } from "@/followups";
import { ChatTabNav } from "@/components/chat-tab-nav";
import { activeTabColorVars } from "@/lib/active-tab-color";
import { avatarImageUrl, WidgetThemeContext } from "@/lib/widget-images";
import { launcherFaceUrl, launcherHeight, launcherShowsFace, launcherStyleOf, launcherTexts } from "@/lib/launcher-style";
import { LauncherContent } from "@/components/launcher-content";
import { FaqTab } from "@/components/faq-tab";
import { DOCKED_FRAME_STYLE, findVisibleDockSlot, prefillComposer, useDockSlot } from "@/lib/dock-slot";
import { phoneOpensFullscreen } from "@/lib/phone-frame";
import { getChatStrings } from "@/strings";
import {
  getGatedItem,
  readConsent,
  setGatedItem,
  rememberSessionChoice,
} from "@/lib/consent-storage";
import { createConsentSendGate, type ConsentSendGate } from "@/lib/consent-send-gate";
// Shared with the admin live preview so the preview can never render header
// colors the widget would not (cards rjvide6yfrwt, 1d1k60cjaawb).
import { contrastColor } from "@/lib/brand-color";
import { applyWidgetRootTheme } from "@/lib/widget-root-theme";
import { bootElapsedMs, widgetBoot } from "@/lib/widget-boot";
import { TEASER_DISMISSED_KEY, TEASER_SESSION_KEY, proactiveQuiet } from "@/lib/invite-gate";
import { resolveShopNudge, shopNudgeDelaySeconds, type ShopNudge } from "@/lib/shop-nudge";
import {
  EMPTY_CHAT_SESSION,
  chatSessionHeaders,
  chatSessionRefreshDelayMs,
  currentChatSession,
  fetchWithChatSession,
  loadChatSession,
  subscribeChatSession,
  type ChatSession,
} from "@/lib/chat-session";
import { playWidgetSound, unlockAudio, hasWidgetSounds, getSoundMuted, subscribeSoundMuted, setSoundMuted } from "@/sounds";
import { motionDuration, useLauncherMotion, scheduleVisibleTimeout } from "@/widget-motion";
import { BookOpen, RotateCcw, Star, Volume2, VolumeX } from "lucide-react";
import { FeedbackSheet, feedbackAlreadySent, registerFeedbackSender } from "@/components/generative-ui/feedback-sheet";
import { registerMessageRatingSender } from "@/components/generative-ui/message-rating";
import { registerRequestDraftSender } from "@/lib/request-draft-sender";
import { registerHandoffContactSender, registerHandoffNewChat } from "@/lib/handoff-contact";
import { clearVisitorCsat, readCsat, registerCsatSender, setVisitorCsat } from "@/lib/csat";
import { sendVisitorPresence, useVisitorPresence } from "@/lib/visitor-presence";
import { headerIdentity } from "@/lib/header-identity";
import { AssistantAvatar } from "@/components/chat/presentation";
import { HeaderMenu, type HeaderMenuItem } from "@/components/chat/header-menu";
import { HeaderContacts, headerInfoMode, showsContacts, showsHours, useOpeningLine, type BusinessInfo } from "@/components/chat/header-info";
import { ChatSheetHost } from "@/components/chat/sheet";
import { useVisitorIdentity } from "@/hooks/use-visitor-identity";
import { useHelpdeskEntries } from "@/hooks/use-helpdesk-entries";
import { isVisitorUnknown } from "@/lib/visitor-unknown";
import { PreChatForm } from "@/components/pre-chat-form";
import { getDeviceId } from "@/lib/device-id";
import { chatStateKey, folderKey, preChatGateKey, stampedChatState } from "@/lib/storage-expiry";
import { LegalFooter } from "@/components/chat/ai-disclosure";
import { PRODUCT_LINK_EVENT } from "@/lib/product-format";
import { widgetNumber } from "@/lib/widget-numbers";
import { detectHostTheme, rememberHostTheme, watchHostTheme, type ResolvedTheme } from "@/lib/host-theme";
import { restEndpoint } from "@/lib/rest-url";
import { lockPageScroll } from "@/lib/page-scroll-lock";
import { PHONE_QUERY } from "@/launcher/phone-query";


// config.stateScope keeps a second widget on the same host (the alpharecall.com demo) from
// reading or overwriting the open state and conversation of the site's own widget.
const getStorageKey = chatStateKey;

const PRECHAT_GATE_VERSION = "3";
const getConsentGateVersion = (policyVersion?: string) =>
  `${PRECHAT_GATE_VERSION}:${policyVersion?.trim() || "unversioned"}`;

const loadState = () => {
  if (typeof window === "undefined") {
    return { open: false, conversationId: null };
  }
  try {
    // Chat UI state is strictly necessary — user actively opened the widget
    const raw = getGatedItem(getStorageKey(), { strictlyNecessary: true });
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      open: !!parsed.open,
      conversationId: parsed.conversationId ? Number(parsed.conversationId) : null,
    };
  } catch (err) {
    return { open: false, conversationId: null };
  }
};

const saveState = (state: { open: boolean; conversationId: number | null }) => {
  if (typeof window === "undefined") return;
  // Chat UI state is strictly necessary — user actively opened the widget
  // `at` (the last message's time) lets the next visit drop it with the server's chat.
  setGatedItem(getStorageKey(), JSON.stringify(stampedChatState(state)), { strictlyNecessary: true });
};

function isSafeImageUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url) return false;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * "light"/"dark" pin the widget; "system" (the default, "Automatico") follows
 * the host page (lib/host-theme: the site's own marker, then its background,
 * then the OS) and re-evaluates when the site flips its theme. What it sees
 * is left for the widget editor's preview either way.
 */
const useResolvedTheme = (pref: string | undefined): ResolvedTheme => {
  const auto = !pref || pref === "system";
  const [hostTheme, setHostTheme] = React.useState<ResolvedTheme>(() =>
    auto ? detectHostTheme() : "light"
  );
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const refresh = () => {
      const theme = detectHostTheme();
      rememberHostTheme(theme);
      if (auto) setHostTheme(theme);
    };
    refresh();
    if (!auto) return;
    return watchHostTheme(refresh);
  }, [auto]);
  if (!auto) return pref === "dark" ? "dark" : "light";
  return hostTheme;
};

const useMediaQuery = (query: string) => {
  const [matches, setMatches] = React.useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(query).matches;
  });
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia(query);
    const handler = () => setMatches(media.matches);
    handler();
    if (media.addEventListener) {
      media.addEventListener("change", handler);
      return () => media.removeEventListener("change", handler);
    }
    media.addListener(handler);
    return () => media.removeListener(handler);
  }, [query]);
  return matches;
};

/** The thread counts as at the bottom within this many pixels of it. */
const PINNED_BOTTOM_PX = 8;
/** Hidden below the visual viewport by more than this is the on-screen keyboard (toolbars hide less). */
const KEYBOARD_MIN_PX = 120;

/**
 * Phones: the on-screen keyboard (iOS Safari, Chrome's resizes-visual) shrinks only the visual
 * viewport, so a panel anchored to the layout viewport would sit under the keyboard. While
 * `active`, the visual viewport's offset (--ar-vv-top) and the height hidden below it
 * (--ar-vv-bottom) are written on the shell, where widget-design.css's phone rules read them,
 * once per frame at most, with data-keyboard="open" while the keyboard is up (card ejk08bjn3g12; no rule
 * reads it since the sheet takes the whole height anyway). A thread that was at its bottom stays there as the panel shrinks.
 * Focusing the composer scrolls the window back to 0: iOS scrolls the document to reveal the
 * field and would leave the page behind offset under the pinned body.
 */
function useVisualViewportInsets(
  shellRef: React.RefObject<HTMLElement | null>,
  panelRef: React.RefObject<HTMLElement | null>,
  active: boolean,
) {
  React.useLayoutEffect(() => {
    const shell = shellRef.current;
    const panel = panelRef.current;
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!active || !shell || !vv) return undefined;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const thread = panelRef.current?.querySelector<HTMLElement>(".ar-thread-viewport");
      const pinned = !!thread && thread.scrollHeight - thread.scrollTop - thread.clientHeight <= PINNED_BOTTOM_PX;
      const top = Math.max(0, vv.offsetTop);
      const bottom = Math.max(0, document.documentElement.clientHeight - vv.height - vv.offsetTop);
      shell.style.setProperty("--ar-vv-top", `${top}px`);
      shell.style.setProperty("--ar-vv-bottom", `${bottom}px`);
      // The keyboard, not a browser toolbar: the phone sheet then gives up the gap above it.
      if (bottom > KEYBOARD_MIN_PX) shell.dataset.keyboard = "open";
      else delete shell.dataset.keyboard;
      if (thread && pinned) thread.scrollTop = thread.scrollHeight;
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.(".ar-chat-composer")) window.scrollTo(0, 0);
    };
    apply();
    vv.addEventListener("resize", schedule);
    vv.addEventListener("scroll", schedule);
    panel?.addEventListener("focusin", onFocusIn);
    return () => {
      vv.removeEventListener("resize", schedule);
      vv.removeEventListener("scroll", schedule);
      panel?.removeEventListener("focusin", onFocusIn);
      if (frame) window.cancelAnimationFrame(frame);
      shell.style.removeProperty("--ar-vv-top");
      shell.style.removeProperty("--ar-vv-bottom");
      delete shell.dataset.keyboard;
    };
  }, [active, shellRef, panelRef]);
}

/** The longest wait between two reads of a failing server, and the longest Retry-After we follow. */
const POLL_BACKOFF_MAX_MS = 60_000;
const POLL_RETRY_AFTER_MAX_MS = 300_000;

const useHumanPolling = ({
  conversationId,
  restBase,
  nonce,
  chatSig,
  chatTs,
  visitorToken,
  deviceId,
  enabled,
  renewSession,
}: {
  conversationId: number | null;
  restBase: string;
  nonce?: string;
  chatSig?: string;
  chatTs?: string;
  visitorToken?: string | null;
  deviceId?: string | null;
  enabled: boolean;
  /** A 403 may be an expired or dropped session: renewed once per conversation before polling stops. */
  renewSession?: () => Promise<unknown>;
}) => {
  const { appendHumanMessage, setConversationStatus, forgetConversation, forgetVisitor } = useChatRuntime();
  const renewedForRef = React.useRef<number | null>(null);
  const renewSessionRef = React.useRef(renewSession);
  renewSessionRef.current = renewSession;
  const lastSeenRef = React.useRef<string | null>(null);
  const seenHumanRef = React.useRef<Set<string>>(new Set());
  // The first read of a conversation is its past: replies in it are shown, never announced with a sound.
  const firstReadDoneRef = React.useRef(false);

  // Per conversation, not per opening: closing and reopening the chat reads on from where it was.
  React.useEffect(() => {
    // Cursor timestamps come only from the server. Browser time can skip a
    // human reply committed before the first SSE frame or while reopening.
    lastSeenRef.current = null;
    seenHumanRef.current = new Set();
    firstReadDoneRef.current = false;
  }, [conversationId]);

  React.useEffect(() => {
    if (!conversationId || !enabled) return;
    let cancelled = false;
    let timer: number | null = null;
    let running = false;
    let idlePolls = 0;
    // Failed reads in a row, and the wait the server asked for: a server in trouble is asked less and less.
    let failures = 0;
    let retryAfterMs = 0;

    const schedule = (delayMs: number) => {
      if (cancelled) return;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        if (cancelled) return;
        poll().catch((err) => {
          if (import.meta.env.DEV) console.warn("Poll error:", err);
        });
      }, delayMs);
    };

    const poll = async () => {
      if (cancelled || running) return;
      const visibilityState =
        typeof document.visibilityState === "string" ? document.visibilityState : "visible";
      if (visibilityState !== "visible") {
        schedule(12000);
        return;
      }
      running = true;
      try {
        const after = lastSeenRef.current ? `?after=${encodeURIComponent(lastSeenRef.current)}` : "";
        const res = await fetch(restEndpoint(restBase, `/chat-threads/${conversationId}/messages${after}`), {
          headers: {
            ...chatSessionHeaders({ chatSig: chatSig || "", chatTs: chatTs || "", nonce: nonce || "" }),
            ...(visitorToken ? { "X-Visitor-Token": visitorToken } : {}),
            ...(deviceId ? { "X-AlphaRecall-Device-Id": deviceId } : {}),
          },
        });
        if (await isVisitorUnknown(res)) {
          // This browser's visitor was deleted on the server: its token and
          // threads go (the next send starts a new visitor); no session helps.
          cancelled = true;
          forgetVisitor?.();
          return;
        }
        if (res.status === 403 && renewSessionRef.current && renewedForRef.current !== conversationId) {
          // A new session changes chatSig, which restarts this effect; if it does not,
          // the next poll (scheduled below) tries once more and then stops.
          renewedForRef.current = conversationId;
          void renewSessionRef.current().catch(() => undefined);
          return;
        }
        if (res.status === 403 || res.status === 404) {
          // Not this visitor's thread any more, or gone (retention): polling
          // again cannot help. A new conversation or token restarts the effect.
          cancelled = true;
          if (res.status === 404) forgetConversation?.(conversationId);
          return;
        }
        if (!res.ok) {
          failures += 1;
          const seconds = Number(res.headers.get("Retry-After"));
          retryAfterMs = Number.isFinite(seconds) ? Math.min(Math.max(seconds, 0) * 1000, POLL_RETRY_AFTER_MAX_MS) : 0;
          return;
        }
        const data = await res.json();
        failures = 0;
        retryAfterMs = 0;
        if (cancelled) return;
        if (!cancelled && !Array.isArray(data) && data?.status) {
          setConversationStatus(conversationId, String(data.status), data.handoff_contact ?? null);
        }
        // The satisfaction question of a resolved case comes with the conversation's state.
        if (!Array.isArray(data) && data && "csat" in data) setVisitorCsat(conversationId, data.csat);
        const messages = Array.isArray(data) ? data : data?.messages || [];
        let humanMessages = 0;
        let latestSeen = lastSeenRef.current;
        messages.forEach((msg: any) => {
          if (msg.created_at && (!latestSeen || String(msg.created_at) > String(latestSeen))) {
            latestSeen = String(msg.created_at);
          }
          if (msg.role !== "human") return;
          const dedupeKey = String(msg.id ?? `${msg.created_at || ""}:${msg.content || ""}`);
          if (seenHumanRef.current.has(dedupeKey)) return;
          if (cancelled) return;
          seenHumanRef.current.add(dedupeKey);
          if (seenHumanRef.current.size > 512) {
            seenHumanRef.current = new Set(Array.from(seenHumanRef.current).slice(-256));
          }
          humanMessages += 1;
          appendHumanMessage(String(msg.content || ""), { id: msg.id, created_at: msg.created_at, conversationId,
            ...(msg.attachments?.length ? { attachments: msg.attachments } : {}),
            ...(typeof msg.profile_name === "string" ? { profile_name: msg.profile_name } : {}) });
        });
        if (latestSeen) {
          lastSeenRef.current = latestSeen;
        }
        if (humanMessages > 0 && firstReadDoneRef.current) {
          playWidgetSound("reply");
        }
        firstReadDoneRef.current = true;
        idlePolls = humanMessages > 0 ? 0 : Math.min(idlePolls + 1, 8);
      } catch (err) {
        failures += 1;
        retryAfterMs = 0;
        if (import.meta.env.DEV) console.warn("Human polling error:", err);
      } finally {
        running = false;
        if (cancelled) return;
        const idleDelay = idlePolls >= 3 ? 8000 : 4000;
        const backoff = failures > 0 ? Math.min(4000 * 2 ** (failures - 1), POLL_BACKOFF_MAX_MS) : 0;
        schedule(Math.max(idleDelay, backoff, retryAfterMs));
      }
    };

    const onVisibilityChange = () => {
      if (cancelled || running) return;
      const visibilityState =
        typeof document.visibilityState === "string" ? document.visibilityState : "visible";
      if (visibilityState === "visible") {
        idlePolls = 0;
        schedule(150);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    schedule(0);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [conversationId, enabled, restBase, nonce, chatSig, chatTs, visitorToken, deviceId, appendHumanMessage, setConversationStatus, forgetConversation, forgetVisitor]);
};

// Runtime widget config injected via wp_localize_script (window.AlphaRecallChat.config).
// The permissive index signature preserves the many ad-hoc config.* reads (previously
// typed `any`) while documenting the fields PHP sends.
type WidgetConfig = {
  helpdeskEntries?: any[];
  /** The page carries only the first questions: the list is read when the chat is on screen. */
  helpdeskMore?: boolean;
  /** Solid hex selected Chat/FAQ fill; absent/empty uses the theme's neutral gray. */
  activeTabBackgroundColor?: string;
  requireVisitorInfo?: boolean;
  privacyNoticeUrl?: string;
  privacyPolicyVersion?: string;
  autoRegisterWpUsers?: boolean | null;
  botShieldMode?: "off" | "standard" | "strict";
  /** Suffix for the saved open state and conversation (see getStorageKey); absent on client sites. */
  stateScope?: string;
  /** Plan feature flags (PLAN_CATALOG via /tenants/current) as PHP passes them; the widget gates nothing on them. */
  features?: string[];
  /** False when the plan cannot store feedback (free tier); absent means allowed. */
  feedbackEnabled?: boolean;
  logoRemoval?: boolean;
  // Image fields read by launcherImageUrl() and the header avatar.
  launcherImageMode?: string;
  launcherIconUrl?: string;
  logoUrl?: string;
  /** Avatar for the dark theme; empty uses logoUrl for both. */
  logoUrlDark?: string;
  defaultAvatarUrl?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
};

type ChatShellProps = {
  isOpen: boolean;
  isMobile: boolean;
  position: "left" | "right";
  marginX: number;
  marginY: number;
  panelWidth: number;
  widgetStyle: "popup" | "sidepanel";
  onOpenChange: (open: boolean) => void;
  config: any;
  resolvedTheme: string;
  restBase: string;
  nonce?: string;
  chatSig?: string;
  chatTs?: string;
  visitorToken?: string | null;
  deviceId?: string | null;
  conversationId: number | null;
  isRestoringState?: boolean;
  consentOpen: boolean;
  dismissConsent: () => void;
  isRegistering: boolean;
  /** `onNewVisitor` runs before the waiting message is sent, when the server answered with another visitor. */
  registerVisitor: (name: string, email: string, notifyOptIn: boolean, consent?: { chatProcessing: boolean; notifications?: boolean; marketing?: boolean }, policyVersion?: string, onNewVisitor?: () => void) => Promise<void>;
  privacyNoticeUrl?: string;
  policyVersion?: string;
  initialVisitorName?: string;
  initialVisitorEmail?: string;
  requireVisitorInfo: boolean;
  showTeaser: boolean;
  setShowTeaser: (show: boolean) => void;
  /** The shop nudge the invite bubble is showing (a product page, a left cart), instead of the greeting. */
  nudge: ShopNudge | null;
  teaserDismissed: boolean;
  setTeaserDismissed: (dismissed: boolean) => void;
  helpdeskEntries: any[];
  logoRemoval: boolean;
  /** Called while the chat is on screen (open or docked). */
  onShown: () => void;
  /** Ask for a new chat session (after a 403). */
  renewSession?: () => Promise<unknown>;
  /** Goes up when the WordPress user changed: the conversation on screen was the one before's. */
  visitorSwitches?: number;
};

// The launcher's exit and return, on the panel's clock (--ar-duration, --ar-ease): transform and
// opacity only, visibility held until the fade ends as the panel does. The reduced-motion and
// "no motion" rules in widget-design.css are !important and still switch these off.
const LAUNCHER_HIDDEN_STYLE: React.CSSProperties = {
  opacity: 0,
  transform: "scale(0.9)",
  visibility: "hidden",
  pointerEvents: "none",
  transition: "opacity var(--ar-duration) ease, transform var(--ar-duration) var(--ar-ease), filter 160ms ease, visibility 0s linear var(--ar-duration)",
};
// Only while it comes back: at rest the launcher is exactly what src/launcher draws before the app loads.
const LAUNCHER_RETURN_STYLE: React.CSSProperties = {
  transition: "opacity var(--ar-duration) ease, transform 160ms ease, filter 160ms ease",
};

const dockDismissedKey = () => folderKey("alpharecall-dock-dismissed");
const readDockDismissed = () => {
  try { return sessionStorage.getItem(dockDismissedKey()) === "1"; } catch { return false; }
};

function ChatShell({
  isOpen,
  isMobile,
  position,
  marginX,
  marginY,
  panelWidth,
  widgetStyle,
  onOpenChange: setOpen,
  config,
  resolvedTheme,
  restBase,
  nonce,
  chatSig,
  chatTs,
  visitorToken,
  deviceId,
  conversationId,
  isRestoringState,
  consentOpen,
  dismissConsent,
  isRegistering,
  registerVisitor,
  privacyNoticeUrl,
  policyVersion,
  initialVisitorName,
  initialVisitorEmail,
  requireVisitorInfo,
  showTeaser,
  setShowTeaser,
  nudge,
  teaserDismissed,
  setTeaserDismissed,
  helpdeskEntries,
  logoRemoval,
  onShown,
  renewSession,
  visitorSwitches,
}: ChatShellProps) {
  const runtime = useChatRuntime();
  const { clearConversation, isRunning } = runtime;
  // Every opening from here is the visitor's (launcher, invite, a link of the page). A chat restored at page
  // load or opened by the timer is App's own and leaves this false: keyboard focus then stays where it is.
  const openedByVisitorRef = React.useRef(false);
  const onOpenChange = React.useCallback((open: boolean) => {
    openedByVisitorRef.current = open;
    setOpen(open);
  }, [setOpen]);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const dock = useDockSlot(panelRef, isOpen);
  // The visitor can close the panel in the slot too: for the rest of this browser session the
  // widget then behaves as on a page without a slot (launcher, floating panel).
  const [dockDismissed, setDockDismissed] = React.useState(readDockDismissed);
  // Closed with a slot on the page, the panel lives in the slot instead of hiding.
  const docked = !!dock.slot && !isOpen && !dockDismissed;
  // Closed in the slot, the panel fades out where it is (dismissDock) before it leaves the slot's
  // frame: the floating position never shows. `dockLeaving` holds the frame for that fade, and
  // `dockSettling` takes the panel to its hidden floating place with no transition, for one frame.
  const [dockLeaving, setDockLeaving] = React.useState(false);
  const [dockSettling, setDockSettling] = React.useState(false);
  const dockFadeRef = React.useRef<Animation | null>(null);
  const panelDocked = docked || (dockLeaving && !isOpen);
  const shellRef = React.useRef<HTMLDivElement>(null);
  useVisualViewportInsets(shellRef, panelRef, isOpen && isMobile && !panelDocked);
  React.useEffect(() => {
    if (isOpen || docked) onShown();
  }, [isOpen, docked, onShown]);
  const humanHandling = !!runtime.humanHandling;
  // Raw thread status and whether a team member has actually written, for
  // cards that must tell "waiting for the team" from "a person joined".
  const chatStatus = typeof runtime.chatStatus === "string" ? runtime.chatStatus : null;
  const humanJoined = !!runtime.humanJoined;
  const strings = getChatStrings();
  React.useEffect(() => registerHandoffNewChat(clearConversation), [clearConversation]);
  React.useEffect(() => {
    if (visitorSwitches) clearConversation?.();
    // Once per switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitorSwitches]);
  useVisitorPresence({
    conversationId,
    awaitingPerson: !!runtime.awaitingPerson,
    present: isOpen || docked,
    send: (id, state) => sendVisitorPresence({
      restBase,
      conversationId: id,
      state,
      headers: {
        ...chatSessionHeaders({ chatSig: chatSig || "", chatTs: chatTs || "", nonce: nonce || "" }),
        ...(visitorToken ? { "X-Visitor-Token": visitorToken } : {}),
        ...(deviceId ? { "X-AlphaRecall-Device-Id": deviceId } : {}),
      },
    }),
  });
  useHumanPolling({
    conversationId,
    restBase,
    nonce,
    chatSig,
    chatTs,
    visitorToken,
    deviceId,
    enabled: (isOpen || docked) && !!visitorToken && !!chatSig,
    renewSession,
  });
  const isPopup = widgetStyle === "popup";
  const isLeft = position === "left";
  // On a phone the chat covers the screen, or (setting off) opens as a sheet under the top of the page.
  const fullPhone = isMobile && phoneOpensFullscreen(config);
  const phoneSheet = isMobile && !fullPhone && !panelDocked;
  const hasFaq = helpdeskEntries.length > 0;
  const [view, setView] = React.useState<"chat" | "faq">("chat");
  // Once opened, the FAQ stays mounted (hidden like the chat view): its search, open answer and
  // scroll survive a trip to the chat, and its entrance plays once.
  const [faqSeen, setFaqSeen] = React.useState(false);
  if (view === "faq" && !faqSeen) setFaqSeen(true);
  const [feedbackOpen, setFeedbackOpen] = React.useState(false);
  // Feedback is offered once the assistant has answered; while the team is
  // replying a chat turn would reach a person, not the feedback tool.
  const hasAssistantReply = (runtime.messages || []).some((message: any) => message?.role === "assistant" && !message?.metadata?.human && !message?.metadata?.syntheticWelcome);
  const canRate = config.feedbackEnabled !== false && hasAssistantReply && !humanHandling && !feedbackAlreadySent();
  const launcherStyle = launcherStyleOf(config.launcherStyle);
  const launcherText = launcherTexts(launcherStyle, config, strings);
  const launcherFace = launcherShowsFace(launcherStyle) ? launcherFaceUrl(config, resolvedTheme) : "";
  const launcherBrand = config.buttonColor || config.primaryColor || "#10a37f";
  // Barra domanda is the composer: the popup grows up from where the bar sits, its own box in the bar's place.
  const askBar = launcherStyle === "ask-bar";
  const launcherSpace = askBar ? 0 : launcherHeight(launcherStyle) + 14;
  const muted = React.useSyncExternalStore(subscribeSoundMuted, getSoundMuted, () => false);
  const [bootMotionPlayed] = React.useState(() => !!widgetBoot().motionPlayed);
  const launcherMotion = useLauncherMotion(config.launcher_animation || config.launcherAnimation || "none", !isOpen && !isRestoringState, config, 0, bootMotionPlayed);
  // The render that closes the chat starts the launcher's return; it ends after one --ar-duration.
  const [launcherReturning, setLauncherReturning] = React.useState(false);
  const [launcherOpenSeen, setLauncherOpenSeen] = React.useState(isOpen);
  if (launcherOpenSeen !== isOpen) {
    setLauncherOpenSeen(isOpen);
    setLauncherReturning(!isOpen);
  }
  React.useEffect(() => {
    if (!launcherReturning) return undefined;
    const timer = window.setTimeout(() => setLauncherReturning(false), motionDuration(config.motionSpeed) + 50);
    return () => window.clearTimeout(timer);
  }, [launcherReturning, config.motionSpeed]);
  const handleClose = () => onOpenChange(false);
  const wasOpen = React.useRef(false);
  const externalTriggerRef = React.useRef<HTMLElement | null>(null);
  const identity = headerIdentity({
    chatbotName: config.chatbotName,
    headerTitle: config.headerTitle,
    headerSubtitle: config.headerSubtitle,
    fallbackName: strings.assistantFallbackName,
    onlineStatus: strings.onlineStatus,
    personaStatus: strings.personaStatus,
  });
  const title = identity.name;
  const persona = String(config.chatbotName || "").trim();
  const infoMode = headerInfoMode(config);
  const business: BusinessInfo | undefined = config.business && typeof config.business === "object" ? config.business : undefined;
  const openingNow = useOpeningLine(business, strings, String((window as any).AlphaRecallChat?.language || "it"), showsHours(infoMode));
  // The dark avatar, when set, follows the theme on screen and swaps live (card h8dosik1g6ic).
  const avatarSrc = avatarImageUrl(config, resolvedTheme);
  const avatarUrl = isSafeImageUrl(avatarSrc) ? avatarSrc : null;
  // A shop nudge shows in the invite's bubble, with its own sentence and replies.
  const greeting = nudge ? nudge.text : (config.autoOpenGreeting || config.auto_open_greeting);
  const teaserName = persona && config.headerTitle && persona !== config.headerTitle
    ? `${persona} · ${config.headerTitle}` : title;
  // Quick replies only from questions the tenant wrote, never invented ones.
  const teaserReplies: string[] = nudge ? nudge.replies : (Array.isArray(config.starterQuestions) ? config.starterQuestions : [])
    .filter((q: unknown): q is string => typeof q === "string" && q.trim() !== "")
    .slice(0, MAX_STARTER_QUESTIONS);

  const dismissDock = () => {
    const panel = panelRef.current;
    const reduced = typeof window.matchMedia === "function" && !!window.matchMedia("(prefers-reduced-motion: reduce)")?.matches;
    const duration = reduced || config.motionStyle === "none" ? 0 : motionDuration(config.motionSpeed);
    if (panel && duration > 0 && typeof panel.animate === "function") {
      const fade = panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: "ease", fill: "forwards" });
      dockFadeRef.current = fade;
      setDockLeaving(true);
      fade.finished.then(() => {
        if (dockFadeRef.current !== fade) return;
        setDockSettling(true);
        setDockLeaving(false);
      }, () => undefined);
    } else {
      setDockSettling(true);
    }
    setDockDismissed(true);
    try { sessionStorage.setItem(dockDismissedKey(), "1"); } catch { /* private mode: this page view only */ }
    // The launcher comes back in place of the panel; keyboard focus goes with it.
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".ar-chat-launcher")?.focus({ preventScroll: true }));
  };
  // Reopened while the slot is on screen, the chat goes back to it: the same place and size as when the
  // page showed it (card 9awgia5yoe8c: in the demo the floating popup came back at another size).
  const redock = () => {
    setDockDismissed(false);
    try { sessionStorage.removeItem(dockDismissedKey()); } catch { /* private mode */ }
    // The launcher hides with the slot back on screen; focus goes where an open panel puts it.
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLButtonElement>(".ar-chat-header-btn--close")?.focus({ preventScroll: true }));
  };
  const canRedock = !!dock.slot && dock.inView && dockDismissed && !isOpen;
  const openChat = () => {
    if (canRedock) redock();
    else onOpenChange(true);
  };
  // Back in the slot or opened again before the fade ended: the fade stops where the panel is wanted.
  React.useLayoutEffect(() => {
    if (!dockLeaving || (!docked && !isOpen)) return;
    dockFadeRef.current?.cancel();
    dockFadeRef.current = null;
    setDockLeaving(false);
  }, [dockLeaving, docked, isOpen]);
  // The fade is over and the panel has its hidden floating place: drop the held opacity, then give
  // the open/close transition back a frame later, when nothing is left for it to animate.
  React.useLayoutEffect(() => {
    if (!dockSettling) return undefined;
    dockFadeRef.current?.cancel();
    dockFadeRef.current = null;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setDockSettling(false));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [dockSettling]);
  const dockRef = React.useRef({ docked, inView: dock.inView, canRedock, redock });
  dockRef.current = { docked, inView: dock.inView, canRedock, redock };
  // Scrolling back to the slot while the floating panel is open returns the chat to it, before
  // paint: the panel goes straight into the slot (docked, no transition) instead of showing a frame
  // in the corner after the slot is already on screen.
  // On a phone the open panel covers the page, so the slot cannot come into view.
  React.useLayoutEffect(() => {
    if (dock.inView && isOpen && !isMobile && !dockDismissed) onOpenChange(false);
    // Only the moment the slot comes back: opening the panel must not close it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dock.inView]);
  // The slot's own fallback (no JavaScript, chat unavailable) steps aside for the real panel. "floating" is
  // the chat open in its window; "dismissed" is the chat closed in the slot, with only the launcher left.
  const dockState = panelDocked ? "docked" : isOpen ? "floating" : "dismissed";
  React.useEffect(() => {
    if (!dock.slot) return;
    dock.slot.dataset.arDock = dockState;
  }, [dock.slot, dockState]);
  const prefill = dock.slot?.dataset.alpharecallPrefill;
  // Once per page, even if the slot hides and returns at a breakpoint: later the composer belongs to the visitor.
  const prefilledRef = React.useRef(false);
  React.useEffect(() => {
    if (!prefill || !docked || prefilledRef.current) return;
    prefilledRef.current = true;
    prefillComposer(panelRef.current, prefill);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  React.useEffect(() => {
    const openFromPage = (event: Event) => {
      // Cancellation acknowledges that the widget is mounted. Host links can
      // retain a normal contact-page fallback when the widget is unavailable.
      event.preventDefault();
      // The chat is already on screen in its slot: go to it, nothing to open.
      if (dockRef.current.docked && dockRef.current.inView) {
        setView("chat");
        // After the view switch has rendered. Scrolling is wanted here: a slot only a quarter in view may hide the composer.
        requestAnimationFrame(() => panelRef.current?.querySelector<HTMLTextAreaElement>(".ar-chat-composer textarea")?.focus());
        return;
      }
      if (dockRef.current.canRedock) {
        setView("chat");
        dockRef.current.redock();
        return;
      }
      const trigger = document.activeElement;
      if (trigger instanceof HTMLElement && !panelRef.current?.contains(trigger)) {
        externalTriggerRef.current = trigger;
      }
      setView("chat");
      // Focus is the open effect's (below): here the panel is still inert and the call would do nothing.
      onOpenChange(true);
    };
    window.addEventListener("alpharecall:open", openFromPage);
    return () => window.removeEventListener("alpharecall:open", openFromPage);
  }, [onOpenChange]);
  // Taking over from the page's launcher (src/launcher): what the visitor did
  // before this bundle arrived. A launcher click opens the chat (focus on the
  // close button by the effect below), a page's "alpharecall:open" is replayed
  // to the listener above; keyboard focus on the old button moves to this one.
  React.useEffect(() => {
    const boot = widgetBoot();
    boot.mounted = true;
    if (boot.open) {
      // One frame closed first, so the panel animates in as on any other open.
      // The request is taken inside the frame: a re-run effect (StrictMode) still finds it.
      const frame = requestAnimationFrame(() => {
        const byPage = boot.openedBy === "page";
        const trigger = boot.trigger;
        boot.open = false;
        boot.openedBy = undefined;
        boot.trigger = null;
        boot.focusLauncher = false;
        if (!byPage) {
          setView("chat");
          if (dockRef.current.canRedock) dockRef.current.redock();
          else onOpenChange(true);
          return;
        }
        // The page's request, answered as the listener above answers it (slot, focus) ...
        window.dispatchEvent(new Event("alpharecall:open", { cancelable: true }));
        // ... with the element that asked, which focus has left since, as the place to return to.
        if (trigger?.isConnected && !panelRef.current?.contains(trigger) && !(dockRef.current.docked && dockRef.current.inView)) {
          externalTriggerRef.current = trigger;
        }
      });
      return () => cancelAnimationFrame(frame);
    }
    if (boot.focusLauncher) {
      boot.focusLauncher = false;
      document.querySelector<HTMLButtonElement>(".ar-chat-launcher")?.focus({ preventScroll: true });
    }
    return undefined;
    // Once, at mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => {
    if (isOpen && !wasOpen.current) {
      // Restored at load or opened by the timer, the chat leaves focus alone: the visitor may be typing in the
      // page, and the next Space or Enter would close it. On a phone the panel covers the page and takes it.
      const takesFocus = openedByVisitorRef.current || isMobile;
      // Barra domanda opened into the chat: the visitor clicked to type, so the cursor goes to the box.
      if (takesFocus && askBar) focusComposerWhenReady();
      else if (takesFocus) panelRef.current?.querySelector<HTMLButtonElement>(".ar-chat-header-btn--close")?.focus({ preventScroll: true });
    } else if (!isOpen && wasOpen.current) {
      // Re-docked by scrolling back while typing: the visitor stays in the composer.
      const keepFocus = dockRef.current.docked && dockRef.current.inView && panelRef.current?.contains(document.activeElement);
      if (!keepFocus) {
        const trigger = externalTriggerRef.current;
        (trigger?.isConnected ? trigger : document.querySelector<HTMLButtonElement>(".ar-chat-launcher"))?.focus({ preventScroll: true });
      }
      externalTriggerRef.current = null;
    }
    wasOpen.current = isOpen;
  }, [isOpen]);
  // On phones the panel covers the page, so page scrolling is locked while it is open: the body
  // is pinned where it was (lib/page-scroll-lock) and given its offset back on close. Before paint,
  // so the page never shows a frame scrolled to the top.
  React.useLayoutEffect(() => {
    const lock = isOpen && isMobile;
    document.documentElement.classList.toggle("ar-chat-open", lock);
    if (!lock) return undefined;
    const release = lockPageScroll();
    return () => {
      document.documentElement.classList.remove("ar-chat-open");
      release();
    };
  }, [isOpen, isMobile]);
  const handlePanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (docked) return;
    if (event.key === "Escape" && !consentOpen) {
      event.preventDefault();
      handleClose();
    }
    if (event.key !== "Tab" || !isMobile || consentOpen) return;
    const controls = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], textarea:not([disabled]), input:not([disabled]), [tabindex="0"]'
    ) || []).filter((el) => el.getClientRects().length && !el.closest('[inert]'));
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };

  // The thread draws its box a few frames after the panel opens, and focus does not take while the panel is
  // still fading in: try each frame, for up to 1.5 s, until the cursor is in the box.
  const focusComposerWhenReady = () => {
    const started = performance.now();
    const attempt = () => {
      const box = panelRef.current?.querySelector<HTMLTextAreaElement>(".ar-chat-composer textarea");
      if (box && !box.disabled) box.focus({ preventScroll: true });
      if (box && document.activeElement === box) return;
      if (performance.now() - started < 1500) window.requestAnimationFrame(attempt);
    };
    window.requestAnimationFrame(attempt);
  };
  const focusComposer = () => {
    window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLTextAreaElement>(".ar-chat-composer textarea")?.focus({ preventScroll: true });
    });
  };
  // After the consent sheet, when the button that opened it is gone or off. On a phone the box would bring the
  // keyboard up over the answer: the close button takes it, as when the panel opens.
  const focusAfterConsent = () => {
    panelRef.current?.querySelector<HTMLElement>(isMobile ? ".ar-chat-header-btn--close" : ".ar-chat-composer textarea")
      ?.focus({ preventScroll: true });
  };
  const dismissTeaser = () => {
    setShowTeaser(false);
    setTeaserDismissed(true);
    rememberSessionChoice(TEASER_SESSION_KEY());
    setGatedItem(
      TEASER_DISMISSED_KEY(),
      String(Date.now()),
      { strictlyNecessary: false, privacyNoticeConfigured: !!privacyNoticeUrl }
    );
  };

  const hasConversation = (runtime.messages || []).some((message: any) => !message?.metadata?.syntheticWelcome);
  const menuItems: HeaderMenuItem[] = [
    {
      id: "clear",
      label: strings.clearConversation,
      icon: <RotateCcw aria-hidden="true" />,
      onSelect: () => clearConversation?.(),
      disabled: isRunning,
      // The visitor cannot get the chat back, and a person of the team may be about to answer it.
      confirm: hasConversation ? { title: `${strings.clearConversation}?`, back: strings.faqBack } : undefined,
    },
    ...(hasWidgetSounds(config) ? [{
      id: "sounds",
      // A checkbox keeps one label; its checked state says whether sounds are off.
      label: strings.muteSounds,
      icon: muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />,
      onSelect: () => { void unlockAudio(); setSoundMuted(!muted); },
      checked: muted,
    }] : []),
    ...(hasFaq ? [{
      id: "faq",
      label: strings.faqViewLabel,
      icon: <BookOpen aria-hidden="true" />,
      onSelect: () => setView("faq"),
    }] : []),
    ...(canRate ? [{
      id: "rate",
      label: strings.rateChat,
      icon: <Star aria-hidden="true" />,
      onSelect: () => setFeedbackOpen(true),
      disabled: isRunning,
    }] : []),
  ];

  // The slot's box, kept up to date on the panel itself by useDockSlot (lib/dock-slot).
  const dockedStyle: React.CSSProperties = DOCKED_FRAME_STYLE;
  const panelPositionStyle = isPopup && !isMobile ? {
    top: "auto",
    bottom: `${marginY + launcherSpace}px`,
    ...(isLeft ? { left: `${marginX}px` } : { right: `${marginX}px` }),
    width: `${config.panelWidth || 380}px`,
    height: `${config.panelHeight || 520}px`,
    // Reserve the launcher height + a comfortable top gap so a tall panelHeight
    // never crowds the viewport top edge.
    maxHeight: `calc(100dvh - ${marginY + launcherSpace + 46}px)`,
    maxWidth: `calc(100vw - ${marginX * 2}px)`,
    borderRadius: `${config.radius || 18}px`,
  } : {};

  return (
    <div ref={shellRef} className="ar-chat-shell" data-theme={resolvedTheme} data-widget-style={widgetStyle}
      style={{ ...activeTabColorVars(config.activeTabBackgroundColor), "--ar-font-scale": Number(config.fontScale || 1), "--ar-duration": `${motionDuration(config.motionSpeed)}ms` } as React.CSSProperties}
      data-motion={config.motionStyle || "subtle"}
      data-animate-messages={config.animateMessages !== false ? "true" : "false"}
      data-header-style={config.headerStyle || "soft"}
      data-starter-layout={config.starterLayout || "cards"}
      data-show-avatars="true">
      {isMobile && (
        // No drag on the dimmed page reaches the page behind (the sheet leaves it in view).
        <div className={cn("ar-chat-overlay", isOpen && "is-open")} onClick={handleClose} style={{ touchAction: "none" }} />
      )}
      <div
        className={cn(
          "ar-launcher-dock fixed z-[9999] bottom-0",
          position === "left" ? "left-0" : "right-0",
        )}
        style={{
          marginLeft: position === "left" ? `${marginX}px` : undefined,
          marginRight: position === "right" ? `${marginX}px` : undefined,
          marginBottom: `${marginY}px`,
        }}
        hidden={docked && dock.inView}
      >
        {showTeaser && !isOpen && greeting ? (
          <div className="ar-teaser-bubble ar-teaser" data-position={position} data-nudge={nudge?.kind} role="region" aria-label={teaserName}>
            <div className="ar-teaser-row">
              <AssistantAvatar name={title} imageUrl={avatarUrl} size="sm" />
              <button
                type="button"
                className="ar-teaser-body"
                onClick={() => {
                  setShowTeaser(false);
                  onOpenChange(true);
                }}
              >
                <span className="ar-teaser-name">{teaserName}</span>
                <span className="ar-teaser-text">{greeting}</span>
              </button>
              <button type="button" className="ar-teaser-close" onClick={dismissTeaser} aria-label={strings.dismissLabel}>
                <XIcon aria-hidden="true" />
              </button>
            </div>
            {teaserReplies.length > 0 ? (
              <div className="ar-teaser-replies">
                {teaserReplies.map((question) => (
                  <button key={question} type="button" className="ar-teaser-reply" onClick={() => {
                    setShowTeaser(false);
                    setView("chat");
                    onOpenChange(true);
                    void runtime.sendMessage?.(question);
                  }}>{question}</button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {/* Stays mounted while the chat is open: it fades and shrinks away as the panel comes in and
            back as it leaves, instead of popping out of and into the page. */}
        <button
          className="ar-chat-launcher"
          data-style={launcherStyle}
          data-animation={launcherMotion.animation}
          data-hidden={isOpen ? "true" : undefined}
          type="button"
          aria-label={launcherText.aria}
          aria-expanded={isOpen}
          aria-controls="ar-chat-panel"
          aria-hidden={isOpen || undefined}
          inert={isOpen || undefined}
          tabIndex={isOpen ? -1 : undefined}
          onClick={() => (isOpen ? onOpenChange(false) : openChat())}
          style={{
            "--ar-launcher-brand": launcherBrand,
            "--ar-launcher-ink": contrastColor(launcherBrand),
            ...(isOpen ? LAUNCHER_HIDDEN_STYLE : launcherReturning ? LAUNCHER_RETURN_STYLE : null),
          } as React.CSSProperties}
        >
          <LauncherContent style={launcherStyle} label={launcherText.label} sub={launcherText.sub}
            faceUrl={isSafeImageUrl(launcherFace) ? launcherFace : null} />
        </button>
      </div>

      <div
        id="ar-chat-panel"
        ref={panelRef}
        role={isMobile && !docked ? "dialog" : "complementary"}
        aria-modal={isMobile && isOpen ? true : undefined}
        aria-label={config.headerTitle || config.chatbotName || strings.chatTab}
        onKeyDown={handlePanelKeyDown}
        className={cn(
          "ar-chat-panel fixed z-[9999] flex flex-col",
          // On a phone the box comes from the stylesheet (inset: 0, or the sheet's insets), never 100vw/100vh:
          // 100vh is the tall viewport with the toolbars hidden, 100vw counts a scrollbar.
          !isPopup && !isMobile && "top-0 h-screen",
          !isPopup && !isMobile && (isLeft ? "left-0" : "right-0"),
        )}
        data-phone-fullscreen={phoneSheet ? "false" : undefined}
        data-open={isOpen || panelDocked ? "true" : "false"}
        data-docked={panelDocked ? "true" : undefined}
        data-position={position}
        data-widget-style={widgetStyle}
        data-view={view}
        data-human={humanHandling ? "true" : undefined}
        data-chat-status={chatStatus || undefined}
        data-handoff-contact={runtime.handoffContact || undefined}
        data-human-joined={humanJoined ? "true" : undefined}
        data-restoring={isRestoringState ? "true" : undefined}
        aria-hidden={!isOpen && !docked}
        inert={!isOpen && !docked}
        style={panelDocked ? dockedStyle : {
          ...(dockSettling ? { transition: "none" } : null),
          ...(phoneSheet ? {
            // The sheet's box is in widget-design.css (Phones); only the corner radius comes from here.
            "--ar-sheet-radius": `${widgetNumber("radius", config.radius)}px`,
          } as React.CSSProperties : isMobile ? {} : !isPopup ? {
            width: `${panelWidth}px`,
            height: "100dvh",
            marginLeft: isLeft ? "0px" : undefined,
            marginRight: !isLeft ? "0px" : undefined,
            borderRadius: "0px",
          } : {}),
          ...panelPositionStyle,
        }}
      >
        <div className="ar-chat-animate ar-chat-header" data-view={view} data-info={infoMode}>
          {view === "chat" ? (
            <div className="ar-chat-identity">
              {avatarUrl ? (
                <img src={avatarUrl} alt={config.chatbotName || strings.assistantFallbackName} className="ar-chat-avatar" />
              ) : (
                <AssistantAvatar name={title} className="ar-chat-avatar ar-chat-avatar--initial" />
              )}
              <div className="ar-chat-header-text">
                <div className="ar-chat-header-name">{title}</div>
                <div className="ar-chat-header-status">
                  <span className="ar-status-dot" aria-hidden="true" data-closed={!humanHandling && openingNow && !openingNow.open ? "" : undefined} />
                  <span className="ar-chat-header-status-text">
                    {humanHandling ? strings.humanHandlingLabel : openingNow ? openingNow.text : identity.status}
                  </span>
                </div>
              </div>
            </div>
          ) : null}
          {view === "chat" && openingNow ? (
            // New conversation only (CSS): the header's own line while the contact card holds the name.
            <div className="ar-header-note">
              <span className="ar-status-dot" aria-hidden="true" data-closed={openingNow.open ? undefined : ""} />
              <span>{openingNow.text}</span>
            </div>
          ) : null}
          {hasFaq ? (
            <ChatTabNav activeTab={view} onChange={setView} chatLabel={strings.chatTab} faqLabel={strings.faqTab} />
          ) : null}
          <div className="ar-chat-header-actions">
            {view === "chat" && showsContacts(infoMode) ? <HeaderContacts business={business} strings={strings} /> : null}
            {view === "chat" ? <HeaderMenu label={strings.moreOptions} items={menuItems} /> : null}
            <button
              type="button"
              onClick={() => (docked ? dismissDock() : onOpenChange(false))}
              className="ar-chat-header-btn ar-chat-header-btn--close"
              aria-label={strings.closeChat}
              title={strings.closeChat}
            >
              <XIcon aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="ar-chat-body">
          <ChatSheetHost>
            <div
              className="ar-chat-views"
              aria-hidden={consentOpen || undefined}
              inert={consentOpen || undefined}
            >
              <div className="ar-chat-animate ar-view ar-view--chat" hidden={view !== "chat"}>
                <MessageThreadFull className="h-full" />
              </div>
              {hasFaq && (faqSeen || view === "faq") ? (
                <div className="ar-chat-animate ar-view ar-view--faq" hidden={view !== "faq"}>
                  <FaqTab
                    active={view === "faq"}
                    entries={helpdeskEntries}
                    assistantName={persona || title}
                    askDisabled={isRunning}
                    onAskAbout={(q) => {
                      setView("chat");
                      void runtime.sendMessage?.(q);
                    }}
                    onOpenChat={() => {
                      setView("chat");
                      focusComposer();
                    }}
                  />
                </div>
              ) : null}
            </div>
            {consentOpen ? (
              <PreChatForm
                strings={strings}
                onSubmit={(n, e, opt, consent, polVer) => registerVisitor(n, e, opt, consent, polVer, () => {
                  // The conversation belongs to the visitor before: the API refuses it to the new one.
                  if (conversationId) runtime.forgetConversation?.(conversationId);
                })}
                onDismiss={dismissConsent}
                onFocusLost={focusAfterConsent}
                isSubmitting={isRegistering}
                privacyNoticeUrl={privacyNoticeUrl}
                policyVersion={policyVersion}
                initialName={initialVisitorName || ""}
                initialEmail={initialVisitorEmail || ""}
              />
            ) : null}
            <FeedbackSheet
              open={feedbackOpen}
              onClose={() => setFeedbackOpen(false)}
              onSubmit={(text) => {
                // Stars and the required comment go out as a normal turn, so the
                // agent's feedback tool records them.
                setFeedbackOpen(false);
                setView("chat");
                void runtime.sendMessage?.(text);
              }}
            />
          </ChatSheetHost>
        </div>
        <LegalFooter strings={strings} humanHandling={humanHandling} hidden={view === "faq"}>
          {privacyNoticeUrl ? (
            <a
              href={privacyNoticeUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={strings.privacyNoticeLinkLabel}
            >
              {strings.privacyShort}
            </a>
          ) : null}
          {!logoRemoval ? (
            <a className="ar-chat-branding" href="https://alpharecall.com/" target="_blank" rel="noopener noreferrer">
              <span className="ar-chat-branding-prefix">Powered by </span>Alpha Recall
            </a>
          ) : null}
        </LegalFooter>
      </div>
    </div>
  );
}

export function App() {
  const chatConfig = typeof window !== "undefined" ? (window as any).AlphaRecallChat || {} : {};
  const config: WidgetConfig = chatConfig.config || {};
  const [deviceId] = React.useState<string | null>(() =>
    config.botShieldMode === "off" ? null : getDeviceId()
  );
  chatConfig.deviceId = deviceId;
  const restBase = String(chatConfig.restUrl || "").replace(/\/$/, "");
  const streamUrl = String(chatConfig.streamUrl || "");
  // The session (the signature, and a logged-in user's nonce and details) comes from
  // POST /chat-session, never from the page, which stays cacheable (lib/chat-session.ts).
  // The launcher started it with this app; it is renewed five minutes before it expires,
  // and again after a 403. Values an older cached page printed are not read.
  const [session, setSession] = React.useState<ChatSession>(() => currentChatSession() ?? EMPTY_CHAT_SESSION);
  const sessionRef = React.useRef(session);
  React.useEffect(() => {
    const take = (next: ChatSession) => {
      if (sessionRef.current === next) return;
      sessionRef.current = next;
      setSession(next);
    };
    const unsubscribe = subscribeChatSession(take);
    // One that arrived between the first render and this subscription.
    const latest = currentChatSession();
    if (latest) take(latest);
    return unsubscribe;
  }, []);
  const nonce = session.nonce;
  const chatSig = session.chatSig;
  const chatTs = session.chatTs;
  const wpUser = session.user;
  const requireVisitorInfo = config.requireVisitorInfo === true;
  // The "Powered by Alpha Recall" credit is opt-in: it shows only when PHP says the owner
  // asked for it (logoRemoval === false). A config without the key shows no credit.
  const logoRemoval: boolean = config.logoRemoval !== false;
  // GDPR Phase 1: privacy notice URL + policy version + auto-register gate
  const privacyNoticeUrl: string | undefined = config.privacyNoticeUrl || undefined;
  const policyVersion: string | undefined = config.privacyPolicyVersion || undefined;
  // Auto-registration of logged-in WordPress users is an explicit tenant opt-in:
  // a missing flag must not create an identified visitor row without a decision.
  const autoRegisterWpUsers = config.autoRegisterWpUsers === true;
  // ePrivacy: whether the tenant has configured a privacy notice (enables consent gate)
  const privacyNoticeConfigured = !!privacyNoticeUrl;

  const ensureFreshPublicSignature = React.useCallback(
    (options?: { force?: boolean }): Promise<ChatSession> => loadChatSession(options),
    []
  );
  const renewSession = React.useCallback(() => loadChatSession({ force: true }), []);
  const visitorHeaders = React.useCallback((current: ChatSession, token: string): Record<string, string> => ({
    "Content-Type": "application/json",
    ...chatSessionHeaders(current),
    "X-Visitor-Token": token,
    ...(deviceId ? { "X-AlphaRecall-Device-Id": deviceId } : {}),
  }), [deviceId]);

  React.useEffect(() => {
    let retryTimer: number | null = null;
    // A refresh still in flight when the effect is cleaned up must not schedule a retry nobody clears.
    let disposed = false;
    // No session yet (0): ask now, which joins the request the launcher started.
    const delay = chatSessionRefreshDelayMs(sessionRef.current);
    const timer = window.setTimeout(() => {
      void ensureFreshPublicSignature().catch(() => {
        if (disposed) return;
        retryTimer = window.setTimeout(() => {
          void ensureFreshPublicSignature().catch(() => undefined);
        }, 30000);
      });
    }, Math.min(delay, 2147483647));
    const refreshOnResume = () => {
      if (document.visibilityState === "visible") {
        void ensureFreshPublicSignature().catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", refreshOnResume);
    window.addEventListener("focus", refreshOnResume);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", refreshOnResume);
      window.removeEventListener("focus", refreshOnResume);
    };
  }, [chatTs, ensureFreshPublicSignature]);

  // Set once the chat is on screen (opened, or shown in a page slot): from then on an anonymous
  // visitor session may be prepared ahead of the first message. A hover that loads the app does not.
  const [chatShown, setChatShown] = React.useState(false);
  const markChatShown = React.useCallback(() => setChatShown(true), []);
  const helpdeskEntries = useHelpdeskEntries(config, restBase, chatShown);
  const {
    visitorToken, visitorName, isRegistering, registerVisitor, ensureVisitorToken, forgetVisitorToken, renewVisitorToken,
    knownVisitorToken, visitorSwitches,
  } = useVisitorIdentity({
    restBase,
    nonce,
    chatSig,
    chatTs,
    deviceId,
    wpUser,
    requireVisitorInfo,
    autoRegisterWpUsers,
    privacyNoticeConfigured,
    sessionWanted: chatShown,
    getSession: ensureFreshPublicSignature,
  });
  React.useEffect(() => {
    const handleConsentDecision = (event: Event) => {
      const detail = (event as CustomEvent<{
        action_id?: unknown;
        decision?: unknown;
        respond?: (result: { ok: boolean; status: number }) => void;
      }>).detail;
      if (
        typeof detail?.action_id !== "string" ||
        (detail.decision !== "accept" && detail.decision !== "decline") ||
        typeof detail.respond !== "function"
      ) {
        return;
      }

      void (async () => {
        try {
          await ensureFreshPublicSignature();
          const token = await ensureVisitorToken();
          if (!token) {
            detail.respond!({ ok: false, status: 403 });
            return;
          }
          const response = await fetchWithChatSession(`${restBase}/visitor-consent-decision`, (current) => ({
            method: "POST",
            headers: visitorHeaders(current, token),
            body: JSON.stringify({
              action_id: detail.action_id,
              decision: detail.decision,
            }),
          }));
          detail.respond!({ ok: response.ok, status: response.status });
        } catch {
          detail.respond!({ ok: false, status: 0 });
        }
      })();
    };

    window.addEventListener("alpharecall:consent-decision", handleConsentDecision);
    return () => window.removeEventListener("alpharecall:consent-decision", handleConsentDecision);
  }, [deviceId, ensureFreshPublicSignature, ensureVisitorToken, restBase, visitorHeaders]);
  // Thumbs on answers post through the same signed visitor headers.
  React.useEffect(() => registerMessageRatingSender(async (id, rating) => {
    try {
      await ensureFreshPublicSignature();
      const token = await ensureVisitorToken();
      if (!token) return false;
      const response = await fetchWithChatSession(`${restBase}/chat-messages/${id}/rating`, (current) => ({
        method: "POST",
        headers: visitorHeaders(current, token),
        body: JSON.stringify({ rating }),
      }));
      return response.ok;
    } catch {
      return false;
    }
  }), [deviceId, ensureFreshPublicSignature, ensureVisitorToken, restBase, visitorHeaders]);
  // Contact, quote and call-back cards: the request is stored only by this confirm.
  React.useEffect(() => registerRequestDraftSender(async (draftId, decision, fields) => {
    try {
      await ensureFreshPublicSignature();
      const token = await ensureVisitorToken();
      if (!token) return { ok: false, status: 403 };
      const response = await fetchWithChatSession(`${restBase}/visitor-request-draft`, (current) => ({
        method: "POST",
        headers: visitorHeaders(current, token), keepalive: true,
        body: JSON.stringify({ draft_id: draftId, decision, ...(fields && Object.keys(fields).length ? { fields } : {}) }),
      }));
      if (!response.ok) return { ok: false, status: response.status };
      const body = await response.json().catch(() => null);
      return {
        ok: true,
        state: body?.state ?? (decision === "confirm" ? "confirmed" : "cancelled"),
        confirmedAt: typeof body?.confirmed_at === "string" ? body.confirmed_at : null,
        deduped: !!body?.deduped,
      };
    } catch {
      return { ok: false, status: 0 };
    }
  }), [deviceId, ensureFreshPublicSignature, ensureVisitorToken, restBase, visitorHeaders]);
  const consentGateVersion = getConsentGateVersion(policyVersion);
  const [consentGranted, setConsentGranted] = React.useState(() => {
    if (typeof window === "undefined" || readConsent() !== "granted") return false;
    return getGatedItem(preChatGateKey(), { strictlyNecessary: true }) === consentGateVersion;
  });
  const [consentOpen, setConsentOpen] = React.useState(false);
  const consentSendGateRef = React.useRef<ConsentSendGate | null>(null);
  if (!consentSendGateRef.current) {
    consentSendGateRef.current = createConsentSendGate(() => setConsentOpen(true));
  }

  const finishConsentRequest = React.useCallback((permission: SendPermission) => {
    setConsentOpen(false);
    consentSendGateRef.current?.finish(permission);
  }, []);

  const requestSendPermission = React.useCallback(async (): Promise<SendPermission> => {
    try {
      if (!requireVisitorInfo) {
        const signature = await ensureFreshPublicSignature();
        const token = await ensureVisitorToken();
        if (!token) return { allowed: false, error: "No visitor session" };
        return {
          allowed: true,
          visitorToken: token,
          chatSig: signature.chatSig,
          chatTs: signature.chatTs,
          nonce: signature.nonce,
        };
      }
      // Refresh before opening the consent gate so visitor registration also
      // receives a current anti-abuse capability after a long-idle tab.
      await ensureFreshPublicSignature();
      // Read after the session: it may have just confirmed, or dropped, a logged-in user's token.
      const knownToken = consentGranted ? knownVisitorToken() : null;
      const permission = knownToken
        ? { allowed: true, visitorToken: knownToken }
        : await consentSendGateRef.current!.request();
      if (!permission.allowed) return permission;
      const signature = await ensureFreshPublicSignature();
      return {
        ...permission,
        chatSig: signature.chatSig,
        chatTs: signature.chatTs,
        nonce: signature.nonce,
      };
    } catch (error) {
      if (import.meta.env.DEV) console.warn("Chat signature refresh failed:", error);
      return { allowed: false, error: (error instanceof Error && error.message) || "Chat session failed" };
    }
  }, [consentGranted, ensureFreshPublicSignature, ensureVisitorToken, knownVisitorToken, requireVisitorInfo]);

  // The server no longer has this browser's visitor (visitor_unknown; a ban
  // never says so): drop the token, make a new visitor and hand it to the
  // runtime, which sends the question again once. A site that asks who is
  // writing shows its visitor-info form again.
  const recoverVisitor = React.useCallback(async (): Promise<SendPermission> => {
    try {
      const token = await renewVisitorToken();
      const permission: SendPermission = token
        ? { allowed: true, visitorToken: token }
        : requireVisitorInfo
          ? await consentSendGateRef.current!.request()
          : { allowed: false };
      if (!permission.allowed || !permission.visitorToken) return { allowed: false };
      const signature = await ensureFreshPublicSignature();
      return { ...permission, chatSig: signature.chatSig, chatTs: signature.chatTs, nonce: signature.nonce };
    } catch (error) {
      if (import.meta.env.DEV) console.warn("New visitor session failed:", error);
      return { allowed: false };
    }
  }, [ensureFreshPublicSignature, renewVisitorToken, requireVisitorInfo]);

  React.useEffect(() => () => {
    consentSendGateRef.current?.cancel();
  }, []);

  const initial = React.useMemo(() => loadState(), []);
  // A page with a slot always starts with the chat in the slot, whatever the last page left open.
  const startOpen = initial.open && !findVisibleDockSlot();
  const [isOpen, setIsOpen] = React.useState(startOpen);
  const [conversationId, setConversationId] = React.useState<number | null>(initial.conversationId);
  // The hand-off card: the e-mail of a visitor who does not want to wait.
  React.useEffect(() => {
    if (!conversationId) return undefined;
    return registerHandoffContactSender(async (body) => {
      try {
        await ensureFreshPublicSignature();
        const token = await ensureVisitorToken();
        if (!token) return { ok: false, status: 403 };
        const response = await fetchWithChatSession(`${restBase}/visitor-handoff-contact`, (current) => ({
          method: "POST",
          headers: visitorHeaders(current, token),
          body: JSON.stringify({ thread_id: conversationId, ...body }),
        }));
        if (!response.ok) return { ok: false, status: response.status };
        const data = await response.json().catch(() => null);
        return { ok: true, stage: data?.stage === "sent" ? "sent" : "details" };
      } catch {
        return { ok: false, status: 0 };
      }
    });
  }, [conversationId, deviceId, ensureFreshPublicSignature, ensureVisitorToken, restBase, visitorHeaders]);
  // The satisfaction question after a resolved case: the vote, then the optional comment.
  React.useEffect(() => {
    clearVisitorCsat(conversationId);
    if (!conversationId) return undefined;
    return registerCsatSender(async (answer) => {
      try {
        await ensureFreshPublicSignature();
        const token = await ensureVisitorToken();
        if (!token) return { ok: false, status: 403 };
        const response = await fetchWithChatSession(`${restBase}/visitor-csat`, (current) => ({
          method: "POST",
          headers: visitorHeaders(current, token),
          body: JSON.stringify({ thread_id: conversationId, ...answer }),
        }));
        if (!response.ok) return { ok: false, status: response.status };
        const data = await response.json().catch(() => null);
        return { ok: true, csat: readCsat(data?.csat) };
      } catch {
        return { ok: false, status: 0 };
      }
    });
  }, [conversationId, deviceId, ensureFreshPublicSignature, ensureVisitorToken, restBase, visitorHeaders]);
  const conversationIdRef = React.useRef(conversationId);
  conversationIdRef.current = conversationId;
  // "Valuta la conversazione" stores feedback directly. A backend without the
  // route answers 404/405 or rest_no_route: the sheet then falls back to the
  // chat turn. Any other failure is an error the visitor can retry.
  React.useEffect(() => registerFeedbackSender(async ({ rating, comment, idempotencyKey }) => {
    try {
      await ensureFreshPublicSignature();
      const token = await ensureVisitorToken();
      if (!token) return "error";
      const response = await fetchWithChatSession(`${restBase}/visitor-feedback`, (current) => ({
        method: "POST",
        headers: visitorHeaders(current, token),
        body: JSON.stringify({
          rating,
          comment,
          conversation_id: conversationIdRef.current,
          idempotency_key: idempotencyKey,
        }),
      }));
      if (response.ok) return "ok";
      if (response.status === 404 || response.status === 405) return "missing";
      const body = await response.json().catch(() => null);
      if (body?.code === "rest_no_route") return "missing";
      // Safety net for a plan without tools (the menu item is normally hidden
      // by feedbackEnabled): fall back to the chat turn instead of a retry
      // that cannot succeed. The proxy sends code "plan_required"; older
      // ones only the "Paid license required for tools." text.
      if (response.status !== 403) return "error";
      const code = String(body?.code ?? "");
      const reason = `${body?.error ?? ""} ${body?.detail ?? ""} ${body?.message ?? ""}`;
      return code === "plan_required" || /licen[sz]/i.test(reason) ? "missing" : "error";
    } catch {
      return "error";
    }
  }), [deviceId, ensureFreshPublicSignature, ensureVisitorToken, restBase, visitorHeaders]);
  const [followups, setFollowups] = React.useState<string[]>([]);
  const [showTeaser, setShowTeaser] = React.useState(false);
  const [nudge, setNudge] = React.useState<ShopNudge | null>(null);
  const [teaserDismissed, setTeaserDismissed] = React.useState(false);
  const isMobile = useMediaQuery(PHONE_QUERY);

  // Track whether this is the initial render so we can skip animations
  // when restoring a previously-open chat across page navigation.
  const [isRestoringState, setIsRestoringState] = React.useState(startOpen);
  React.useEffect(() => {
    if (isRestoringState) {
      // Allow one frame for the panel to render at its final position,
      // then re-enable transitions for subsequent open/close actions.
      const raf = requestAnimationFrame(() => {
        setIsRestoringState(false);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isRestoringState]);

  // Auto-open / teaser bubble timer. A shop nudge (lib/shop-nudge: a product page, a cart with something
  // in it) takes the invite's place on its page, at its own delay, and shares its limits.
  React.useEffect(() => {
    const nudgeDelay = shopNudgeDelaySeconds(config);
    const delay = nudgeDelay || Number(config.autoOpenDelay || config.auto_open_delay || 0);
    if (delay <= 0 || isOpen || teaserDismissed || findVisibleDockSlot()) return;
    // Closed by hand, or the chat was opened, earlier in this visit or under 24 hours ago: not again.
    if (proactiveQuiet(config)) return;

    let stopped = false;
    const show = (shopNudge: ShopNudge | null) => {
      // Set cooldown so auto-open doesn't re-arm after manual close.
      // For non-consenting users setGatedItem returns false silently: the
      // session flag (strictly necessary) keeps the invite from showing again
      // on the next page of this visit, and setTeaserDismissed(true) on this one.
      setGatedItem(TEASER_DISMISSED_KEY(), String(Date.now()), {
        strictlyNecessary: false,
        privacyNoticeConfigured: !!privacyNoticeUrl,
      });
      rememberSessionChoice(TEASER_SESSION_KEY());
      setTeaserDismissed(true);
      const greeting = config.autoOpenGreeting || config.auto_open_greeting;
      if (shopNudge) {
        // A nudge is only ever the bubble: it never opens the chat by itself.
        setNudge(shopNudge);
        setShowTeaser(true);
      } else if (greeting) {
        setShowTeaser(true);
      } else {
        setIsOpen(true);
      }
      playWidgetSound("attention");
    };
    const cancel = scheduleVisibleTimeout(() => {
      if (!nudgeDelay) { show(null); return; }
      // The cart is read now, when the nudge is due; a chat opened meanwhile (stopped) wins.
      void resolveShopNudge(config, getChatStrings() as unknown as Record<string, string>).then((resolved) => {
        if (!stopped && resolved) show(resolved);
      });
    // The delay counts from the page's launcher start, not from when this bundle loaded.
    }, Math.max(0, delay * 1000 - bootElapsedMs()));
    return () => { stopped = true; cancel(); };

  }, [config.shopNudge, config.autoOpenDelay, config.auto_open_delay, config.autoOpenGreeting, config.auto_open_greeting, config.attentionSound, config.attention_sound, isOpen, teaserDismissed]);

  React.useEffect(() => {
    if (!hasWidgetSounds(config)) return;
    const prime = () => { if (!getSoundMuted()) void unlockAudio(); };
    document.addEventListener("pointerdown", prime);
    document.addEventListener("keydown", prime);
    return () => { document.removeEventListener("pointerdown", prime); document.removeEventListener("keydown", prime); };
  }, [config]);

  const resolvedTheme = useResolvedTheme(config.theme);

  React.useEffect(() => {
    saveState({ open: isOpen, conversationId });
  }, [isOpen, conversationId]);

  // A product card opens its page on this site in the same tab. The side panel
  // comes back open next to it; on a phone the chat would cover the product,
  // so it comes back closed and the launcher reopens the same conversation.
  React.useEffect(() => {
    const leaving = () => {
      if (isMobile) saveState({ open: false, conversationId });
    };
    window.addEventListener(PRODUCT_LINK_EVENT, leaving);
    return () => window.removeEventListener(PRODUCT_LINK_EVENT, leaving);
  }, [isMobile, conversationId]);

  // A web link tapped in the chat on a phone minimizes it (card z57vpoygu23e): open over the page the
  // visitor would not see that it changed, and the new tab would start open too (the state is shared).
  // Not tel:/mailto: (no page to see), not links outside the chat, not a chat docked in the page.
  React.useEffect(() => {
    if (!isMobile || !isOpen) return undefined;
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>(".ar-chat-panel:not([data-docked]) a[href]");
      if (!link || !/^https?:$/.test(link.protocol)) return;
      setIsOpen(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [isMobile, isOpen]);

  React.useLayoutEffect(() => {
    const body = document.body;
    body.classList.add("ar-chat-host");
    return () => {
      body.classList.remove("ar-chat-host");
      body.style.removeProperty("--ar-chat-panel-width");
      body.classList.remove("ar-chat-open-right");
      body.classList.remove("ar-chat-open-left");
    };
  }, []);

  // Before paint: a side panel restored open on page load pads the page in the same frame
  // that shows the panel, instead of one frame later (the page snapped left by the panel width).
  // The launcher (src/launcher, padPageForRestoredPanel) already applied the same classes and
  // width at load, so this takes over without a change. The push is one step (index.css: the body
  // has no transition), so nothing needs switching off around it.
  React.useLayoutEffect(() => {
    const panelWidth = Number(config.panelWidth || 420);
    const position = config.position === "left" ? "left" : "right";
    const currentWidgetStyle = config.widgetStyle === "popup" ? "popup" : "sidepanel";

    if (currentWidgetStyle === "sidepanel") {
      document.body.style.setProperty("--ar-chat-panel-width", `${panelWidth}px`);
      const shouldOpen = isOpen && !isMobile;
      document.body.classList.toggle("ar-chat-open-right", shouldOpen && position === "right");
      document.body.classList.toggle("ar-chat-open-left", shouldOpen && position === "left");
    } else {
      // Popup mode: no body push
      document.body.classList.remove("ar-chat-open-right", "ar-chat-open-left");
      document.body.style.removeProperty("--ar-chat-panel-width");
    }
  }, [isOpen, isMobile, config.panelWidth, config.position, config.widgetStyle]);

  React.useEffect(() => {
    const root = document.getElementById("alpharecall-chat-root");
    if (!root) return;
    applyWidgetRootTheme(root, config, resolvedTheme);
  }, [config, resolvedTheme]);

  const position = config.position === "left" ? "left" : "right";
  const widgetStyle = config.widgetStyle === "popup" ? "popup" : "sidepanel";
  const panelWidth = Number(config.panelWidth || 420);
  // Clamped as the editor and the PHP save clamp them: a value saved before
  // those limits ("", -50, 99999) must not push the launcher off screen.
  const marginX = widgetNumber("marginX", config.marginX);
  const marginY = widgetNumber("marginY", config.marginY);

  const runtimeConfig = React.useMemo(
    () => ({
      restBase,
      streamUrl,
      nonce,
      chatSig,
      chatTs,
      conversationId,
      visitorToken,
      deviceId,
      beforeSend: requestSendPermission,
      recoverVisitor,
      onVisitorUnknown: forgetVisitorToken,
      getSession: ensureFreshPublicSignature,
      onFeedback: playWidgetSound,
      setConversationId: (id: number | null) => setConversationId(id),
      setFollowups: (items: string[]) => setFollowups(items),
    }),
    [restBase, streamUrl, nonce, chatSig, chatTs, conversationId, visitorToken, deviceId, requestSendPermission, recoverVisitor, forgetVisitorToken, ensureFreshPublicSignature]
  );

  return (
    <WidgetThemeContext.Provider value={resolvedTheme}>
    <ChatRuntimeProvider config={runtimeConfig}>
      <FollowupsProvider value={{ followups, setFollowups }}>
        <ChatShell
          isOpen={isOpen}
          isMobile={isMobile}
          position={position}
          marginX={marginX}
          marginY={marginY}
          panelWidth={panelWidth}
          widgetStyle={widgetStyle}
          onOpenChange={(open) => {
            if (open && !isOpen) playWidgetSound("open");
            setIsOpen(open);
            if (open) { setShowTeaser(false); setTeaserDismissed(true); rememberSessionChoice(TEASER_SESSION_KEY()); }
          }}
          config={config}
          resolvedTheme={resolvedTheme}
          restBase={restBase}
          nonce={nonce}
          chatSig={chatSig}
          chatTs={chatTs}
          visitorToken={visitorToken}
          deviceId={deviceId}
          conversationId={conversationId}
          isRestoringState={isRestoringState}
          consentOpen={consentOpen}
          dismissConsent={() => finishConsentRequest({ allowed: false })}
          isRegistering={isRegistering}
          registerVisitor={async (n, e, opt, consent, polVer, onNewVisitor) => {
            const token = await registerVisitor(
              n,
              e,
              opt,
              wpUser?.wp_user_id,
              wpUser?.avatar_url,
              consent ? { consentPurposes: consent, policyVersion: polVer } : undefined
            );
            // Rendered at once: the waiting message goes out as soon as the permission below is given.
            if (token !== visitorToken && onNewVisitor) flushSync(onNewVisitor);
            setGatedItem(preChatGateKey(), consentGateVersion, { strictlyNecessary: true });
            setConsentGranted(true);
            finishConsentRequest({ allowed: true, visitorToken: token });
          }}
          privacyNoticeUrl={privacyNoticeUrl}
          policyVersion={policyVersion}
          initialVisitorName={wpUser?.display_name || visitorName || ""}
          initialVisitorEmail={wpUser?.user_email || ""}
          requireVisitorInfo={requireVisitorInfo}
          showTeaser={showTeaser}
          setShowTeaser={setShowTeaser}
          nudge={nudge}
          teaserDismissed={teaserDismissed}
          setTeaserDismissed={setTeaserDismissed}
          helpdeskEntries={helpdeskEntries}
          logoRemoval={logoRemoval}
          onShown={markChatShown}
          renewSession={renewSession}
          visitorSwitches={visitorSwitches}
        />
      </FollowupsProvider>
    </ChatRuntimeProvider>
    </WidgetThemeContext.Provider>
  );
}
