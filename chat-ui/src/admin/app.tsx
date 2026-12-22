import "./lib/input-modality";
import { Component, lazy, Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { AppProvider, useApp, useAppStatic } from "./app-context";
import { AdminShell } from "./components/layout/admin-shell";
import { useOwnPageHead } from "./components/layout/frame-context";
import { DashboardPage } from "./components/dashboard/dashboard-page";
import { Bones } from "./components/shared/bones";
import { Panel } from "./components/shared/kit";
import { PageSkeleton } from "./components/shared/loading-skeleton";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BackgroundJobsProvider } from "./hooks/use-background-jobs";
import { NavProvider, useNav } from "./lib/nav-context";
import { pageIdOf, type NavLeaf } from "./lib/nav";
import { idleWarmList, leafOpened, registerLeafPrefetch, saveDataRequested, warmIdle } from "./lib/page-prefetch";
import { useSupportTeamPlanRequired } from "./lib/support-team";

/**
 * Oggi (the landing page) ships in admin.js with the shell; every other page
 * is its own chunk, fetched the first time its section opens (card
 * jc8185x03q9p: the one 3.5 MB file parsed every page's code on every load).
 * vite.admin.config.ts builds them as ES modules and writes admin.js, the
 * classic script WordPress enqueues, as a loader for the app chunk.
 *
 * Chunks are also fetched ahead: when a link to the page is hovered, focused
 * or touched (NavLink), and one by one while the browser is idle after load
 * (PageWarmup). A page whose chunk is already there renders straight away,
 * without passing through the skeleton.
 */
type PageComponent<P> = ComponentType<P> & { prefetch: () => Promise<unknown> };

function page<P extends object>(load: () => Promise<Record<string, unknown>>, name: string): PageComponent<P> {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;
  const fetchChunk = () => {
    if (!pending) {
      pending = load().then(
        (module) => (loaded = module[name] as ComponentType<P>),
        (error) => {
          // A failed prefetch must not stick: the real open asks again.
          pending = null;
          throw error;
        }
      );
    }
    return pending;
  };
  const Lazy = lazy(async () => ({ default: await fetchChunk() })) as unknown as ComponentType<P>;
  function Page(props: P) {
    // Decided once per mount: switching from the lazy wrapper to the loaded
    // component later would remount the page.
    const [Direct] = useState(() => loaded);
    return Direct ? <Direct {...props} /> : <Lazy {...props} />;
  }
  Page.prefetch = fetchChunk;
  return Page;
}

const StatsPage = page(() => import("./components/dashboard/stats-page"), "StatsPage");
const PeoplePage = page(() => import("./components/people/people-page"), "PeoplePage");
const ContentPage = page<{ view?: "knowledge" | "business" }>(() => import("./components/content/content-page"), "ContentPage");
const HelpdeskPage = page(() => import("./components/helpdesk/helpdesk-page"), "HelpdeskPage");
const ConversionsPage = page<{ initialTab?: string }>(() => import("./components/conversions/conversions-page"), "ConversionsPage");
const SettingsView = page<{ view: "team" | "access" | "messages" | "notifications" | "privacy" | "advanced" | "integrations" }>(
  () => import("./components/settings/settings-page"), "SettingsView",
);
/** Personalizzazione: the editor with its live preview, which no other page needs. */
const ChatCustomizer = page(() => import("./components/settings/chat-customizer"), "ChatCustomizer");
const StrumentiPage = page(() => import("./components/assistant/strumenti-page"), "StrumentiPage");
const ProvaPage = page(() => import("./components/assistant/prova-page"), "ProvaPage");
const UpgradePage = page(() => import("./components/upgrade/upgrade-page"), "UpgradePage");

// Shown to few admins (first setup, or a restart from Avanzate): it brings the
// live widget preview, its CSS and framer-motion, so it is a chunk of its own.
const OnboardingModal = lazy(async () => ({
  default: (await import("./components/onboarding/onboarding-modal")).OnboardingModal,
}));

/** The chunk behind each leaf (see LeafPage), for prefetching. */
const LEAF_CHUNK: Record<string, { prefetch: () => Promise<unknown> }> = {
  "inbox/persone": PeoplePage,
  "richieste/elenco": ConversionsPage,
  "richieste/agenda": ConversionsPage,
  "assistente/contenuti": ContentPage,
  "assistente/dati": ContentPage,
  "assistente/faq": HelpdeskPage,
  "assistente/strumenti": StrumentiPage,
  "assistente/prova": ProvaPage,
  "widget/widget": ChatCustomizer,
  "statistiche/statistiche": StatsPage,
  "impostazioni/team": SettingsView,
  "impostazioni/accessi": SettingsView,
  "impostazioni/messaggi": SettingsView,
  "impostazioni/notifiche": SettingsView,
  "impostazioni/privacy": SettingsView,
  "impostazioni/avanzate": SettingsView,
  "integrazioni/integrazioni": SettingsView,
  "impostazioni/piano": UpgradePage,
};

registerLeafPrefetch((leafId) => LEAF_CHUNK[leafId]?.prefetch());

/** Idle warm-up order: the pages opened most after Oggi, then the rest in menu order. */
const WARM_FIRST = ["inbox/persone", "richieste/elenco", "assistente/contenuti", "statistiche/statistiche"];
/** Leave the landing page's own requests alone for this long before warming. */
const WARM_DELAY_MS = 3000;

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

/**
 * Fetches the page chunks the user can open, one per idle period, so the
 * first visit to a section finds its code there. Skipped when the browser
 * asks to save data.
 *
 * After the chunks of the pages opened most (WARM_FIRST) come the GETs those
 * pages ask for when they open (lib/page-prefetch), so their first visit
 * finds the rows too: one request per idle period, each sent when the one
 * before has answered, at most IDLE_WARM_MAX, none while the tab is hidden,
 * none for an answer already in memory. Then the other chunks.
 */
function usePageWarmup(): void {
  const { sections, listedLeaves } = useNav();
  useEffect(() => {
    if (!sections || !listedLeaves || saveDataRequested()) return;
    const open = sections.flatMap((s) => listedLeaves(s.id).map((l) => l.id)).filter((id) => id in LEAF_CHUNK);
    const first = WARM_FIRST.filter((id) => open.includes(id));
    type Step = () => Promise<unknown>;
    const chunk = (id: string): Step => () => LEAF_CHUNK[id].prefetch().catch(() => {});
    const queue: Step[] = [
      ...first.map(chunk),
      // Listed when its turn comes: by then the landing page's own requests
      // are in memory, and what they answered is not asked for twice.
      () => {
        queue.unshift(...idleWarmList(first).map((path): Step => () => warmIdle(path)));
        return Promise.resolve();
      },
      ...open.filter((id) => !WARM_FIRST.includes(id)).map(chunk),
    ];
    const win = window as IdleWindow;
    let cancelled = false;
    let timer = 0;
    let idle = 0;
    const next = () => {
      if (cancelled) return;
      const step = queue.shift();
      if (!step) return;
      void step().finally(schedule);
    };
    const schedule = () => {
      if (cancelled || !queue.length) return;
      if (win.requestIdleCallback) idle = win.requestIdleCallback(next, { timeout: 4000 });
      else timer = window.setTimeout(next, 300);
    };
    timer = window.setTimeout(schedule, WARM_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idle) win.cancelIdleCallback?.(idle);
    };
  }, [sections, listedLeaves]);
}

/**
 * One leaf of lib/nav.ts -> the page that renders it. Access is checked by
 * the router (a leaf the user cannot open is never routed to), so there is
 * no isAdmin gate here.
 */
function LeafPage({ id, params }: { id: string; params: Record<string, string> }) {
  // Before the page's own effects send its first requests (a child's effects
  // run before this component's): what it asks for now is learned for the
  // warm-up. A no-op on every render but the first of a leaf.
  leafOpened(id);
  switch (id) {
    case "oggi/oggi":
      return <DashboardPage />;
    case "inbox/persone":
      return <PeoplePage />;
    case "richieste/elenco":
      // `tab` also arrives as a router param (Ctrl K results), which the dev
      // server cannot put on its URL where `tab` is the section.
      return <ConversionsPage initialTab={params.tab} />;
    case "richieste/agenda":
      return <ConversionsPage initialTab="appointments" />;
    case "assistente/contenuti":
      return <ContentPage view="knowledge" />;
    case "assistente/dati":
      return <ContentPage view="business" />;
    case "assistente/faq":
      return <HelpdeskPage />;
    case "assistente/strumenti":
      return <StrumentiPage />;
    case "assistente/prova":
      return <ProvaPage />;
    case "widget/widget":
      return <ChatCustomizer />;
    case "statistiche/statistiche":
      return <StatsPage />;
    case "impostazioni/team":
      return <SettingsView view="team" />;
    case "impostazioni/accessi":
      return <SettingsView view="access" />;
    case "impostazioni/messaggi":
      return <SettingsView view="messages" />;
    case "impostazioni/notifiche":
      return <SettingsView view="notifications" />;
    case "impostazioni/privacy":
      return <SettingsView view="privacy" />;
    case "integrazioni/integrazioni":
      return <SettingsView view="integrations" />;
    case "impostazioni/avanzate":
      return <SettingsView view="advanced" />;
    case "impostazioni/piano":
      return <UpgradePage />;
    default:
      return null;
  }
}

/** The captured skeleton of the page whose chunk is on its way, where there is one. */
const LEAF_BONES: Record<string, string> = {
  "statistiche/statistiche": "stats",
  "richieste/elenco": "conversions-list",
  "richieste/agenda": "conversions-agenda",
  "assistente/contenuti": "content-documents",
  "assistente/faq": "helpdesk-list",
};

/**
 * Pages that show no title row of their own (Statistiche's head is sr-only):
 * the frame's default title must not
 * sit above their skeleton either, or the page jumps up when it arrives.
 */
const HEADLESS_LEAVES = new Set(["statistiche/statistiche"]);

function WithoutDefaultHead({ children }: { children: ReactNode }) {
  useOwnPageHead();
  return <>{children}</>;
}

/** The inbox's panes, empty, on the canvas: the page draws the same panels. */
function PanelsLoading() {
  return (
    <div className="ar-loading-panels" aria-hidden="true">
      <Panel width={310} className="ar-loading-list">
        <div className="ar-loading-rows">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      </Panel>
      <Panel grow className="ar-loading-pane" />
    </div>
  );
}

function PageLoading({ leaf }: { leaf: NavLeaf }) {
  if (leaf.frame?.panels) return <PanelsLoading />;
  const bones = LEAF_BONES[leaf.id];
  const body = bones ? (
    <Bones name={bones} loading>{null}</Bones>
  ) : leaf.frame?.fill ? (
    // A page that fills the frame: one block of that size, not a card grid.
    <div className="ar-loading-fill" aria-hidden="true">
      <Skeleton className="h-full w-full rounded-lg" />
    </div>
  ) : (
    <PageSkeleton />
  );
  return HEADLESS_LEAVES.has(leaf.id) ? <WithoutDefaultHead>{body}</WithoutDefaultHead> : body;
}

/**
 * A notice in place of the page. A leaf whose page pads itself (frame `panels`
 * or `flush`) leaves the frame with no padding, and `panels` with no surface
 * either: the notice brings them (frame.css).
 */
function FrameNotice({ children }: { children: ReactNode }) {
  const { leaf } = useNav();
  if (leaf.frame?.panels) return <Panel grow className="ar-frame-notice">{children}</Panel>;
  if (leaf.frame?.flush) return <div className="ar-frame-notice">{children}</div>;
  return <>{children}</>;
}

function ChunkFailed() {
  const { t } = useApp();
  return (
    <FrameNotice>
      <div role="alert" className="flex flex-col items-start gap-3 py-6">
        <p className="text-sm">{t("nav.shell.pageLoadFailed")}</p>
        <Button variant="secondary" onClick={() => window.location.reload()}>{t("nav.shell.reload")}</Button>
      </div>
    </FrameNotice>
  );
}

/**
 * A page chunk that does not arrive: offline, or a tab opened before a plugin
 * update asks for chunk files the update replaced. A reload fetches the new
 * admin.js and its chunks. Keyed by page, so the next section tries again.
 */
class PageChunkBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <ChunkFailed /> : this.props.children;
  }
}

/** An optional chunk (the setup) that fails to load leaves the app as it is. */
class QuietBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** True from the first render where `want` was true, for good. */
function useLatch(want: boolean): boolean {
  const latched = useRef(false);
  if (want) latched.current = true;
  return latched.current;
}

/**
 * A Team di supporto member on a plan without it: the AlphaRecall API refuses
 * their Messaggi and Richieste calls with 403 support_team_plan_required (the
 * plugin keeps the role and the dashboard open on every plan), so after that
 * answer say why instead of a page of errors. The plugin's own copy of the
 * plan never decides it.
 */
export function SupportTeamPaused() {
  const { t } = useApp();
  const { leaf } = useNav();
  // Where the frame draws no title of its own (Messaggi), this is the screen's.
  const Title = leaf.frame?.panels ? "h1" : "h2";
  return (
    <FrameNotice>
      <div role="status" className="flex max-w-xl flex-col items-start gap-2 py-6" data-testid="support-team-paused">
        <Title className="p-0 text-base font-semibold">{t("supportTeam.pausedTitle")}</Title>
        <p className="text-sm">{t("supportTeam.pausedBody")}</p>
      </div>
    </FrameNotice>
  );
}

function AdminContent() {
  const { leaf, pageKey, params } = useNav();
  const { isAdmin, onboardingCompleted } = useAppStatic();
  const planRefused = useSupportTeamPlanRequired();
  usePageWarmup();
  // Contenuti and Dati aziendali are the two tabs of one page that keeps
  // unsaved drafts of both: one key, so switching between them keeps them.
  const key = pageKey.replace(leaf.id, pageIdOf(leaf));

  // The setup is mounted while it is due, and from Avanzate on (where it is
  // restarted): mounted there with the setup still complete, it knows a later
  // restart for what it is. Once mounted it stays, as it always did.
  const onboarding = useLatch(isAdmin && (!onboardingCompleted || leaf.id === "impostazioni/avanzate"));

  return (
    <>
      <AdminShell>
        {!isAdmin && planRefused ? (
          <SupportTeamPaused />
        ) : (
          <PageChunkBoundary key={key}>
            <Suspense fallback={<PageLoading leaf={leaf} />}>
              <LeafPage key={key} id={leaf.id} params={params} />
            </Suspense>
          </PageChunkBoundary>
        )}
      </AdminShell>
      {onboarding && (
        <QuietBoundary>
          <Suspense fallback={null}>
            <OnboardingModal />
          </Suspense>
        </QuietBoundary>
      )}
    </>
  );
}

function AdminAppInner() {
  const { isAdmin } = useAppStatic();
  return (
    <BackgroundJobsProvider enabled={isAdmin}>
      <NavProvider>
        <AdminContent />
      </NavProvider>
    </BackgroundJobsProvider>
  );
}

export function AdminApp() {
  return (
    <AppProvider>
      <AdminAppInner />
    </AppProvider>
  );
}
