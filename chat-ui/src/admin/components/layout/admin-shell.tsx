import React, { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { useNav, useNavBadge } from "@/admin/lib/nav-context";
import { useAppViewport } from "@/admin/hooks/use-app-viewport";
import { PaletteLauncher } from "./palette-launcher";
import { PageHeadView } from "@/admin/components/shared/kit";
import { cn } from "@/admin/lib/utils";
import { plural } from "@/admin/lib/i18n";
import { setWpMenuCount } from "@/admin/lib/wp-nav";
import { TopBar } from "./top-bar";
import { SubNav, useLeafDescription, useLeafLabel } from "./sub-nav";
import { FrameProvider, useFrame } from "./frame-context";
import { OPEN_SUPPORT_EVENT } from "./frame-events";
import { useInboxCount } from "./use-inbox-count";

// The support chat brings a markdown renderer (~450 kB) most visits never
// open: its own chunk, fetched on the first open.
const SupportChatPopup = lazy(async () => ({
  default: (await import("@/admin/components/support/support-chat-popup")).SupportChatPopup,
}));

/** A support chunk that does not arrive closes the popup with a toast, not the whole app. */
/** How long the support panel takes to slide out (support-panel.css, ar-support-out). */
const SUPPORT_CLOSE_MS = 220;

class SupportChunkBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The app frame (x / x-top / x-panels): the canvas, the top bar, and the
 * white panel the page lives in, with the section's sub nav on its left.
 *
 * Layout per leaf comes from lib/nav.ts (`frame`) and can be overridden by
 * the page with useFrameLayout(): `fill` (the page scrolls itself), `flush`
 * (no padding), `panels` (no white panel: the page draws <Panel>s).
 */
function Frame({ children }: { children: React.ReactNode }) {
  useAppViewport();
  const { t, isAdmin } = useApp();
  const { leaf, route, visit, clearParams } = useNav();
  const frame = useFrame();
  const mainRef = useRef<HTMLDivElement>(null);

  // Every navigation opens its page at the top, as a page load would: links,
  // navigate(), the WordPress menu and Back/Forward alike. The app scrolls
  // .ar-main, not the window, so the browser does nothing here by itself.
  // After commit, before paint: the new page is already the one scrolled.
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [visit]);
  const label = useLeafLabel();
  const description = useLeafDescription();
  const inboxCount = useInboxCount();
  useNavBadge("inbox/persone", inboxCount || null);
  useEffect(() => {
    setWpMenuCount("inbox", inboxCount, inboxCount ? plural(t, "nav.shell.inboxWaitingOne", "nav.shell.inboxWaiting", inboxCount) : "");
  }, [inboxCount, t]);
  // The support side panel: "closing" keeps it mounted while it slides out.
  const [support, setSupport] = useState<"closed" | "open" | "closing">("closed");
  const [supportThread, setSupportThread] = useState<number | null>(null);
  const supportOpen = support !== "closed";
  const closeSupport = useCallback(() => setSupport((now) => (now === "open" ? "closing" : now)), []);
  useEffect(() => {
    if (support !== "closing") return;
    const done = setTimeout(() => setSupport((now) => (now === "closing" ? "closed" : now)), SUPPORT_CLOSE_MS);
    return () => clearTimeout(done);
  }, [support]);

  useEffect(() => {
    // The help chat is the site owner's: the Team di supporto never opens it (S076).
    if (!isAdmin) return;
    const open = (event: Event) => {
      const id = Number((event as CustomEvent<{ threadId?: number | null }>).detail?.threadId);
      setSupportThread(Number.isSafeInteger(id) && id > 0 ? id : null);
      setSupport("open");
    };
    window.addEventListener(OPEN_SUPPORT_EVENT, open);
    // "&ar_support=<thread id>": the link in the e-mail that carries an operator's reply.
    const linked = Number(new URLSearchParams(window.location.search).get("ar_support"));
    if (Number.isSafeInteger(linked) && linked > 0) {
      clearParams(["ar_support"]);
      setSupportThread(linked);
      setSupport("open");
    }
    return () => window.removeEventListener(OPEN_SUPPORT_EVENT, open);
  }, [clearParams, isAdmin]);

  const layout = { ...leaf.frame, ...(frame?.override ?? {}) };
  const showDefaultHead = !layout.panels && (frame?.ownHeads ?? 0) === 0;

  const head = showDefaultHead ? (
    <PageHeadView title={label(leaf)} help={description(leaf)} className="ar-default-head" />
  ) : null;

  return (
    // Height comes from admin.css (.ar-shell-height): WordPress's admin bar is
    // 32px on desktop but 46px under 783px, so a hardcoded calc cuts off the
    // bottom of the app on narrow viewports.
    <div className="ar-frame ar-shell-height">
      <TopBar supportOpen={support === "open"} onCloseSupport={closeSupport} />
      {/* The page and the support panel share the space under the top bar: the bar never narrows. */}
      <div className="ar-stage" data-support={support === "open" ? "open" : undefined}>
      {/* One tree for every layout: a page that switches to `panels` from
          its own effect must not be remounted by the switch. */}
      <div className={cn("ar-body", layout.panels ? "ar-body-panels" : "ar-panel")}>
        {!layout.panels && <SubNav section={route.section} />}
        {/* A plain <div>, not <main> nor any landmark: WordPress already wraps
            the screen in #wpbody[role=main], the target of its "Salta al
            contenuto principale" link. A second main inside it failed both
            landmark rules, and a region here would sit between that main and
            the pages' own <aside>s and named panels (nested complementary,
            duplicate "Conversazioni" landmarks). */}
        <div
          ref={mainRef}
          className={cn(
            "ar-main",
            layout.panels && "ar-main-panels",
            layout.fill && "ar-main-fill",
            layout.flush && "ar-main-flush"
          )}
          data-admin-ready
          data-leaf={leaf.id}
        >
          {head}
          {children}
        </div>
      </div>
      {supportOpen && (
        <SupportChunkBoundary
          onFail={() => {
            setSupport("closed");
            toast.error(t("nav.shell.pageLoadFailed"));
          }}
        >
          <Suspense fallback={null}>
            <SupportChatPopup onClose={closeSupport} threadId={supportThread} closing={support === "closing"} />
          </Suspense>
        </SupportChunkBoundary>
      )}
      </div>
      <PaletteLauncher />
    </div>
  );
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <FrameProvider>
      <Frame>{children}</Frame>
    </FrameProvider>
  );
}
