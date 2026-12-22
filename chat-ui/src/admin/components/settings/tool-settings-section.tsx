import { Fragment, useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { handoffState } from "./team-handoff";
import { useSettings } from "@/admin/hooks/use-settings";
import { Button } from "@/components/ui/button";
import { apiFetch, errorText } from "@/admin/lib/api";
import { usePoll } from "@/admin/lib/poll";
import { formatDayTime } from "@/admin/lib/format";
import { interpolate, plural } from "@/admin/lib/i18n";
import { NavLink } from "@/admin/lib/nav-context";
import { Group, Row, Toggle } from "@/admin/components/shared/kit";
import { PlanLock } from "@/admin/components/shared/plan-lock";
import { toolLocked } from "./tool-plan";
import type { GoogleCalendarConnection } from "@/admin/components/integrations/google-calendar-setup";
import {
  Mail,
  Megaphone,
  ClipboardList,
  CalendarCheck,
  Building,
  Phone,
  Headset,
  HelpCircle,
  ShoppingBag,
  Tag,
  Package,
  RotateCcw,
  ShoppingCart,
  Table,
  Map as MapIcon,
  Star,
  NotepadText,
  RefreshCw,
  Check,
  AlertCircle,
  Loader2,
  MessageSquareText,
} from "@/components/icons";
import type { LucideIcon } from "@/components/icons";

/* ------------------------------------------------------------------ */
/*  Tool group definitions                                             */
/* ------------------------------------------------------------------ */

interface ToolDef {
  key: string;
  icon: LucideIcon;
}

interface ToolGroup {
  key: string;
  tools: ToolDef[];
}

// Labels and descriptions live in i18n under assistant.tools.<key>.
// The events tools (event_list, event_register) are hidden until the dashboard
// can create events and list registrations (audit #162); the API never offers
// them, so they have no switch here.
const TOOL_GROUPS: ToolGroup[] = [
  {
    key: "contacts",
    tools: [
      { key: "email_lead", icon: Mail },
      { key: "newsletter_subscribe", icon: Megaphone },
      { key: "contact_form", icon: ClipboardList },
    ],
  },
  {
    key: "bookings",
    tools: [
      { key: "appointment", icon: CalendarCheck },
      { key: "callback_request", icon: Phone },
    ],
  },
  {
    key: "support",
    tools: [
      { key: "escalate", icon: Headset },
      { key: "faq_search", icon: HelpCircle },
      { key: "business_info", icon: Building },
    ],
  },
  {
    key: "shop",
    tools: [
      { key: "product_search", icon: ShoppingBag },
      { key: "coupon_check", icon: Tag },
      { key: "order_lookup", icon: Package },
      { key: "order_request", icon: RotateCcw },
      { key: "cart_link", icon: ShoppingCart },
      { key: "product_details", icon: Table },
      { key: "shipping_quote", icon: MapIcon },
    ],
  },
  {
    key: "feedback",
    tools: [
      { key: "feedback", icon: Star },
      { key: "quote_request", icon: NotepadText },
    ],
  },
];

/* ------------------------------------------------------------------ */
/*  Product Sync                                                       */
/* ------------------------------------------------------------------ */

interface SyncStatus {
  last_sync_at: string | null;
  last_sync_status: string | null;
  last_sync_product_count: number | null;
}

/** How long a product sync is watched before the poll gives up. */
const SYNC_WATCH_MS = 30 * 60 * 1000;

function ProductSyncButton({ t }: { t: (k: string) => string }) {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [syncing, setSyncing] = useState(false);

  /** Resolves with the error when the status could not be read (the poll backs off on it). */
  const fetchStatus = useCallback(async (init: RequestInit = { cache: "reload" }): Promise<unknown> => {
    try {
      // Polled every 3s while a product sync runs, so it must bypass the cache.
      const res = await apiFetch<SyncStatus>("/product-sync-status", init);
      setStatus(res);
      if (res.last_sync_status === "syncing") setSyncing(true);
      else setSyncing(false);
      return null;
    } catch (error) {
      return error;
    }
  }, []);

  useEffect(() => { fetchStatus(); }, [fetchStatus]);

  // Poll while syncing: paused in a hidden tab, backing off on errors and
  // 429s, and given up after SYNC_WATCH_MS (a sync stuck on "syncing" must
  // not poll forever; the button comes back and the next visit reads again).
  const syncStarted = useRef(0);
  useEffect(() => { if (syncing) syncStarted.current = Date.now(); }, [syncing]);
  usePoll(async ({ init }) => {
    if (Date.now() - syncStarted.current > SYNC_WATCH_MS) {
      setSyncing(false);
      return;
    }
    const failed = await fetchStatus(init);
    if (failed) throw failed;
  }, { enabled: syncing, intervalMs: 3000, immediate: false, path: "/product-sync-status" });

  const handleSync = async () => {
    setSyncing(true);
    try {
      await apiFetch("/product-sync", { method: "POST" });
      await fetchStatus();
    } catch (error) {
      setSyncing(false);
      // The button going back to rest said nothing: the owner took it for a sync that ran.
      toast.error(errorText(error, t("settings.productSyncStartFailed")));
    }
  };

  const syncedAt = formatDayTime(status?.last_sync_at ?? "") || null;

  return (
    <div className="as-tool-sync" aria-live="polite">
      <Button variant="secondary" size="sm" onClick={handleSync} disabled={syncing}>
        {syncing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
        {syncing
          ? (t("settings.syncingProducts") || "Sincronizzazione...")
          : (t("settings.syncProducts") || "Sincronizza prodotti")}
      </Button>
      {status?.last_sync_status === "completed" && status.last_sync_product_count != null && (
        <span className="flex items-center gap-1.5 text-xs text-ink-2">
          <Check className="size-3.5 text-accent" aria-hidden="true" />
          <span>{plural(t, "settings.productsSyncedOne", "settings.productsSynced", status.last_sync_product_count)}</span>
          {syncedAt && <span className="text-ink-3">({syncedAt})</span>}
        </span>
      )}
      {status?.last_sync_status === "failed" && (
        <span className="flex items-center gap-1.5 text-xs text-tone-red">
          <AlertCircle className="size-3.5" aria-hidden="true" />
          <span>{t("settings.syncFailed") || "Sincronizzazione fallita"}</span>
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  What a tool needs first                                            */
/* ------------------------------------------------------------------ */

/** The line under "Prenota appuntamenti": where the bookings go. Google Calendar is managed in Integrazioni. */
function CalendarLine({ t }: { t: (k: string) => string }) {
  const [connection, setConnection] = useState<GoogleCalendarConnection | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    apiFetch<GoogleCalendarConnection>("/integrations/google-calendar")
      .then((c) => alive && setConnection(c && typeof c === "object" ? c : null))
      // Unknown: say nothing rather than claim a working calendar is not connected.
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  if (connection === undefined) return null;
  // Nothing to offer where AlphaRecall has no Google OAuth client yet.
  if (!connection?.connected && connection?.oauth_ready === false) return null;
  const live = connection?.connected && connection.status === "enabled" && !connection.error_code;
  const text = live
    ? interpolate(t("assistant.tools.calendar.live"), { name: connection!.calendar_name || "Google Calendar" })
    : !connection?.connected
      ? t("assistant.tools.calendar.off")
      : t(connection.error_code ? "assistant.tools.calendar.problem" : "assistant.tools.calendar.paused");
  return (
    <div className="ark-row as-tool-sub" data-testid="tool-calendar">
      <span className="as-tool-sub-text" data-tone={connection?.connected && connection.error_code ? "red" : undefined}>{text}</span>
      <NavLink to="integrazioni/integrazioni" intent="google-calendar" className="as-tool-link">
        {t(connection?.connected ? "assistant.tools.calendar.manage" : "assistant.tools.calendar.connect")}
      </NavLink>
    </div>
  );
}

/** The shop tools work through WooCommerce: says what is missing, with the way there when there is one. */
function useShopNeed(): "plugin" | "setup" | null {
  const [need, setNeed] = useState<"plugin" | "setup" | null>(null);
  useEffect(() => {
    let alive = true;
    apiFetch<{ plugin_detected?: boolean; config?: { enabled?: boolean } }>("/integrations/woocommerce")
      .then((c) => {
        if (!alive || !c || typeof c !== "object") return;
        setNeed(!c.plugin_detected ? "plugin" : !c.config?.enabled ? "setup" : null);
      })
      // Unknown: say nothing rather than claim the store is missing.
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return need;
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

/**
 * Addestramento > Strumenti: what the assistant can do for visitors. One quiet
 * block per kind of help with how many are on, one row per tool (icon, name,
 * switch; what it does behind its "?"). A tool's own options show under it only while it is
 * on; what a tool needs first (Google Calendar, WooCommerce) is a line with a
 * link to Integrazioni, never a card. A tool counts as enabled unless it is
 * explicitly `false`. A tool the plan lacks (Base below a Performance tool) is shown off, its
 * switch disabled, with one plan note above the groups: the chat never offers it. The same for the
 * follow-up questions on the free trial.
 */
export function ToolSettingsSection() {
  const { t, settings, licenseTier } = useApp();
  const { updateTenantDraft } = useSettings();

  const tenant = (settings.tenant_settings || {}) as Record<string, unknown>;
  const enabledTools = (tenant.enabled_tools || {}) as Record<string, boolean>;
  // Follow-up questions are on every paid plan, not on the free trial (Feature.followups in app/plans.py).
  const followupsLocked = licenseTier === "free";
  const followupsEnabled = !followupsLocked && Boolean(tenant.followups_enabled ?? true);
  const appointmentRequirePhone = Boolean(tenant.appointment_require_phone);
  const shopNeed = useShopNeed();

  const locked = (key: string) => toolLocked(key, licenseTier);
  const isOn = (key: string) => !locked(key) && enabledTools[key] !== false;
  const anyLocked = TOOL_GROUPS.some((g) => g.tools.some((tool) => locked(tool.key)));
  // Without WooCommerce the shop tools do not run: their switches keep the owner's choice, the counts leave them out.
  const idle = (groupKey: string) => groupKey === "shop" && shopNeed !== null;
  const total = TOOL_GROUPS.reduce((n, g) => n + (idle(g.key) ? 0 : g.tools.length), 0);
  const activeCount = TOOL_GROUPS.reduce((n, g) => n + (idle(g.key) ? 0 : g.tools.filter((tool) => isOn(tool.key)).length), 0);
  const count = (n: number, of: number) => plural(t, "assistant.tools.countOne", "assistant.tools.count", n, { total: of });

  function handleToggle(toolKey: string, newValue: boolean) {
    updateTenantDraft({
      enabled_tools: { ...enabledTools, [toolKey]: newValue },
    });
  }

  return (
    <div className="as-tools">
      <p className="as-tools-total as-num" data-testid="tools-total">{count(activeCount, total)}</p>
      {anyLocked && <PlanLock plan="business" text={t("planLock.tools")} testId="tools-plan-note" />}
      {followupsLocked && <PlanLock plan="pro" text={t("planLock.followups")} testId="followups-plan-note" />}
      <div className="as-tools-cols">
        {TOOL_GROUPS.map((group) => {
          const on = group.tools.filter((tool) => isOn(tool.key)).length;
          return (
            <Group
              key={group.key}
              className="as-tgroup"
              label={t(`assistant.tools.group.${group.key}`)}
              action={idle(group.key) ? undefined : <span className="as-tgroup-count as-num">{count(on, group.tools.length)}</span>}
            >
              {group.key === "shop" && shopNeed && (
                <div className="ark-row as-tool-need" data-testid="tools-shop-need">
                  <span className="as-tool-sub-text">{t(`assistant.tools.shop.${shopNeed}`)}</span>
                  {shopNeed === "setup" && (
                    <NavLink to="integrazioni/integrazioni" intent="woocommerce" className="as-tool-link">{t("assistant.tools.shop.open")}</NavLink>
                  )}
                </div>
              )}
              {group.tools.map((tool) => {
                const active = isOn(tool.key);
                const planLocked = locked(tool.key);
                const id = `ar-tool-${tool.key}`;
                const label = t(`assistant.tools.${tool.key}.label`);
                const Icon = tool.icon;
                return (
                  <Fragment key={tool.key}>
                    <Row
                      className="as-tool"
                      leading={<Icon className="as-tool-icon" data-on={active || undefined} aria-hidden="true" />}
                      label={label}
                      help={planLocked
                        ? `${t(`assistant.tools.${tool.key}.desc`)}. ${t("assistant.tools.planPerformance")}`
                        : t(`assistant.tools.${tool.key}.desc`)}
                      htmlFor={id}
                    >
                      <Toggle
                        id={id}
                        checked={active}
                        disabled={planLocked}
                        onCheckedChange={(v) => handleToggle(tool.key, v)}
                        aria-label={label}
                      />
                    </Row>
                    {/* The tool's own options, only while it is on. */}
                    {tool.key === "appointment" && active && (
                      <>
                        <div className="ark-row as-tool-sub">
                          <label htmlFor="ar-appointment-phone" className="as-tool-sub-text">{t("labels.appointmentPhoneRequired")}</label>
                          <Toggle
                            id="ar-appointment-phone"
                            checked={appointmentRequirePhone}
                            onCheckedChange={(v) => updateTenantDraft({ appointment_require_phone: v })}
                          />
                        </div>
                        <CalendarLine t={t} />
                      </>
                    )}
                    {/* Where a handoff goes is set in Impostazioni > Team (owner pick 9): its state and the way there. */}
                    {tool.key === "escalate" && active && (
                      <div className="ark-row as-tool-sub" data-testid="tool-escalate-team">
                        <span className="as-tool-sub-text">{handoffState(t, tenant)}</span>
                        <NavLink to="impostazioni/team" className="as-tool-link">{t("teamHandoff.openTeam")}</NavLink>
                      </div>
                    )}
                    {tool.key === "product_search" && active && !idle(group.key) && (
                      <div className="ark-row as-tool-sub"><ProductSyncButton t={t} /></div>
                    )}
                  </Fragment>
                );
              })}
            </Group>
          );
        })}
        <Group className="as-tgroup" label={t("assistant.tools.group.replies")}>
          <Row
            className="as-tool"
            leading={<MessageSquareText className="as-tool-icon" data-on={followupsEnabled || undefined} aria-hidden="true" />}
            label={t("settings.followupSuggestions")}
            help={`${t("settings.followupDesc")} ${t("settings.followupPlan")}`}
            htmlFor="ar-followups"
          >
            <Toggle
              id="ar-followups"
              checked={followupsEnabled}
              disabled={followupsLocked}
              onCheckedChange={(v) => updateTenantDraft({ followups_enabled: v })}
              aria-label={t("settings.followupSuggestions")}
            />
          </Row>
        </Group>
      </div>
    </div>
  );
}
