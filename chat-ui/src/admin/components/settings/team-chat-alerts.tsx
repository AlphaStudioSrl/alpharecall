import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { ApiRequestError } from "@/admin/lib/rate-limit";
import { interpolate } from "@/admin/lib/i18n";
import { PlanLock } from "@/admin/components/shared/plan-lock";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2 } from "@/components/icons";
import { Group, Row, Toggle } from "@/admin/components/shared/kit";
import { LabelWithHelp } from "@/admin/components/shared/help-tooltip";
import "./impostazioni.css";
import { IntegrationLogo } from "./integration-logos";
import { ConsentWaiting, DisconnectConfirm, RowLoading, SELECT_CLASS, reason as apiReason } from "./integration-row-shared";
import { DialogHeadingWithHelp } from "@/admin/components/shared/dialog-heading";

export type ChannelName = "telegram" | "slack";

/** One channel as GET /staff-alerts gives it (app/integrations/team_chat.py). */
export interface ChannelState {
  channel: ChannelName;
  /** False when the service has no Telegram bot yet. */
  available: boolean;
  connected: boolean;
  enabled: boolean;
  /** Slack only: "app" (our Slack app, connected at Slack) or "webhook" (a pasted incoming webhook). */
  mode?: "app" | "webhook" | null;
  /** Slack only: the server has the Slack app, so "Collega Slack" is offered before the webhook. */
  oauth_available?: boolean;
  /** Slack app only: the workspace's name, and true while no channel is chosen yet. */
  workspace?: string | null;
  needs_channel?: boolean;
  /** The chat's name (Telegram), the channel (Slack app) or the tail of the webhook address. Never the secret. */
  target: string | null;
  target_type: string | null;
  events: string[];
  include_contact_details: boolean;
  reminder_minutes: number;
  disabled_reason: string | null;
  last_tested_at: string | null;
  last_success_at: string | null;
  last_error_at: string | null;
  last_error: string | null;
}

export interface StaffAlerts {
  /** False: the service has not switched the alerts on yet ("In arrivo"). Absent on an older service: on. */
  available?: boolean;
  plan_allowed: boolean;
  plan_name: string;
  events: { id: string; label: string }[];
  telegram: ChannelState;
  slack: ChannelState;
}

/** The page to open to connect a channel: the bot in Telegram, the consent page at Slack. */
interface ConnectLink {
  channel: ChannelName;
  link: string;
  /** Telegram only: the link that adds the bot to a group. */
  group_link?: string;
  /** Epoch ms after which the link no longer connects anything. */
  expiresAt: number;
}

interface SlackChannel {
  id: string;
  name: string;
  is_private: boolean;
}

interface Delivery {
  id: number;
  channel: ChannelName;
  event_type: string;
  status: string;
  error: string | null;
}

const POLL_MS = 3000;
const TELEGRAM_LINK = /^https:\/\/t\.me\//;
const SLACK_WEBHOOK = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+(\/[A-Za-z0-9]+){1,3}$/;
const HANDOFF = "escalation.created";
const PLAN_REQUIRED = "staff_alerts_plan_required";

type T = (key: string) => string;

/** What the API said went wrong, in the admin's words; the plan code becomes its sentence. */
function reason(t: T, error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && (error.message === PLAN_REQUIRED || error.code === PLAN_REQUIRED)) {
    return t("teamAlerts.planRequired");
  }
  return apiReason(error, fallback);
}

/** The line under a channel's name: where alerts go, or why they do not. */
function statusLine(t: T, state: ChannelState, planAllowed: boolean, waiting: boolean): { text: string; problem?: string } {
  const telegram = state.channel === "telegram";
  const app = state.mode === "app";
  if (waiting) return { text: t(telegram ? "teamAlerts.waiting" : "teamAlerts.waitingSlack") };
  if (state.disabled_reason === "stopped") return { text: t("teamAlerts.reasonStopped") };
  if (state.disabled_reason === "target_gone") {
    return { text: t(telegram ? "teamAlerts.reasonGoneTelegram" : app ? "teamAlerts.reasonGoneSlackApp" : "teamAlerts.reasonGoneSlack") };
  }
  if (!state.connected) {
    if (telegram && !state.available) return { text: t("teamAlerts.telegramUnavailable") };
    // What the channel is for is the row's help: an idle row has no line under its name.
    return { text: "" };
  }
  if (app && state.needs_channel) {
    return {
      text: state.workspace
        ? interpolate(t("teamAlerts.slackNeedsChannel"), { workspace: state.workspace })
        : t("teamAlerts.slackNeedsChannelPlain"),
    };
  }
  const where = !state.target
    ? t("teamAlerts.connected")
    : app && state.workspace
      ? interpolate(t("teamAlerts.connectedToIn"), { target: state.target, workspace: state.workspace })
      : interpolate(t("teamAlerts.connectedTo"), { target: state.target });
  const text = !planAllowed
    ? `${where} ${t("teamAlerts.pausedPlan")}`
    : state.enabled ? where : `${where} ${t("teamAlerts.paused")}`;
  return { text, problem: state.last_error ? interpolate(t("teamAlerts.lastError"), { error: state.last_error }) : undefined };
}

/**
 * Avvisi in chat al team (Impostazioni > Notifiche): Telegram and Slack, one
 * row each. Telegram connects with a link the owner opens in Telegram (the
 * page polls until the chat appears). Slack connects the same way when the
 * server has our Slack app ("Collega Slack": consent at Slack, then a channel
 * to choose); a pasted incoming webhook, which the API keeps and never gives
 * back, is the other way and the only one on a server without the app.
 */
export function TeamChatAlerts() {
  const { t } = useApp();
  const [data, setData] = useState<StaffAlerts | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<ChannelName | null>(null);
  const [link, setLink] = useState<ConnectLink | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [expired, setExpired] = useState(false);
  const [configuring, setConfiguring] = useState<ChannelName | null>(null);
  const alive = useRef(true);

  const load = useCallback(async (reload = false) => {
    const fresh = await apiFetch<StaffAlerts>("/staff-alerts", reload ? { cache: "reload" } : {});
    if (alive.current) setData(fresh);
    return fresh;
  }, []);

  useEffect(() => {
    alive.current = true;
    load().catch(() => alive.current && setFailed(true));
    return () => {
      alive.current = false;
    };
  }, [load]);

  // Waiting for Telegram or Slack: read the settings again until the chat shows up or the link expires.
  useEffect(() => {
    if (!linkOpen || !link || expired) return;
    const timer = window.setInterval(() => {
      if (Date.now() >= link.expiresAt) {
        setExpired(true);
        return;
      }
      load(true)
        .then((fresh) => {
          if (!alive.current) return;
          if (link.channel === "slack") {
            const slack = fresh.slack;
            if (!slack.connected || slack.mode !== "app" || slack.disabled_reason) return;
            setLinkOpen(false);
            if (slack.needs_channel) {
              // Slack said yes: the one thing left is where to write.
              toast.success(t("teamAlerts.slackChooseToast"));
              setConfiguring("slack");
            } else {
              toast.success(slack.target
                ? interpolate(t("teamAlerts.slackConnectedToast"), { target: slack.target })
                : t("teamAlerts.slackConnectedToastPlain"));
            }
            return;
          }
          if (!fresh.telegram.connected || !fresh.telegram.enabled) return;
          setLinkOpen(false);
          toast.success(fresh.telegram.target
            ? interpolate(t("teamAlerts.connectedToast"), { target: fresh.telegram.target })
            : t("teamAlerts.connectedToastPlain"));
        })
        .catch(() => undefined); // The next tick asks again.
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [linkOpen, link, expired, load, t]);

  const setChannel = (state: ChannelState) =>
    setData((current) => (current ? { ...current, [state.channel]: state } : current));

  async function startTelegram() {
    setBusy("telegram");
    try {
      const made = await apiFetch<{ link: string; group_link: string; expires_in: number }>(
        "/staff-alerts/telegram/connect", { method: "POST" });
      // Only Telegram's own address is opened, as for Slack's consent page below.
      if (!TELEGRAM_LINK.test(made.link)) throw new Error("unexpected address");
      const group_link = TELEGRAM_LINK.test(made.group_link || "") ? made.group_link : undefined;
      setLink({ channel: "telegram", link: made.link, group_link, expiresAt: Date.now() + made.expires_in * 1000 });
      setExpired(false);
      setLinkOpen(true);
    } catch (error) {
      toast.error(reason(t, error, t("teamAlerts.connectFailed")));
    } finally {
      setBusy(null);
    }
  }

  /** Slack's consent page: the API makes the address, the owner opens it, the page waits. */
  async function startSlack() {
    setBusy("slack");
    try {
      const made = await apiFetch<{ authorization_url: string; expires_in: number }>(
        "/staff-alerts/slack/connect", { method: "POST" });
      if (!/^https:\/\/slack\.com\//.test(made.authorization_url)) throw new Error("unexpected address");
      setLink({ channel: "slack", link: made.authorization_url, expiresAt: Date.now() + made.expires_in * 1000 });
      setExpired(false);
      setLinkOpen(true);
    } catch (error) {
      toast.error(reason(t, error, t("teamAlerts.slackConnectFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function setEnabled(channel: ChannelName, enabled: boolean) {
    setBusy(channel);
    try {
      setChannel(await apiFetch<ChannelState>(`/staff-alerts/${channel}`, { method: "PUT", body: JSON.stringify({ enabled }) }));
    } catch (error) {
      toast.error(reason(t, error, t("teamAlerts.saveFailed")));
    } finally {
      setBusy(null);
    }
  }

  if (failed && !data) {
    return (
      <Group label={t("teamAlerts.group")}>
        <Row label={t("teamAlerts.loadFailed")}>
          <Button
            variant="secondary"
            onClick={() => {
              setFailed(false);
              load(true).catch(() => alive.current && setFailed(true));
            }}
          >
            {t("teamAlerts.retry")}
          </Button>
        </Row>
      </Group>
    );
  }
  if (!data) {
    // The group's place while the settings are read, so the line under it does not move. Drawn, not announced.
    return (
      <div aria-hidden="true">
        <Group label={t("teamAlerts.group")}>
          {(["telegram", "slack"] as const).map((name) => (
            <RowLoading key={name} name={name} label={t(`teamAlerts.${name}`)} />
          ))}
        </Group>
      </div>
    );
  }

  // Not switched on yet on the service: both channels listed, nothing to press, the same on every plan.
  if (data.available === false) {
    return (
      <Group label={t("teamAlerts.group")}>
        {(["telegram", "slack"] as const).map((name) => (
          <Row key={name} leading={<IntegrationLogo name={name} />} label={t(`teamAlerts.${name}`)} help={t("teamAlerts.soonBody")}>
            <span className="ars-soon" data-testid={`team-alerts-soon-${name}`}>{t("teamAlerts.soon")}</span>
          </Row>
        ))}
      </Group>
    );
  }

  const waiting = linkOpen && !expired ? link?.channel ?? null : null;
  const linkSlack = link?.channel === "slack";
  const startLink = () => (linkSlack ? void startSlack() : void startTelegram());

  const controls = (state: ChannelState) => {
    const telegram = state.channel === "telegram";
    const name = t(`teamAlerts.${state.channel}`);
    const working = busy === state.channel;
    // Slack through our app when the server has it; else (and as the other way) a webhook.
    const slackApp = !telegram && Boolean(state.oauth_available);
    const connectButton = (label: string) => (
      // The rows' usual size, as Google Calendar's "Collega" beside it (it was smaller, visual sweep 2026-12-17).
      <Button
        variant="secondary"
        disabled={!data.plan_allowed || working}
        onClick={() => (telegram ? void startTelegram() : slackApp ? void startSlack() : setConfiguring("slack"))}
      >
        {working && <Loader2 className="size-4 animate-spin" />}
        {label}
      </Button>
    );
    if (!state.connected) {
      if (telegram && !state.available) return null;
      if (slackApp) {
        return (
          <>
            {connectButton(t("teamAlerts.slackConnect"))}
            <Button variant="ghost" disabled={!data.plan_allowed} onClick={() => setConfiguring("slack")}>
              {t("teamAlerts.slackUseWebhook")}
            </Button>
          </>
        );
      }
      return connectButton(t(state.disabled_reason && telegram ? "teamAlerts.reconnect" : "teamAlerts.connect"));
    }
    if (state.mode === "app" && state.needs_channel) {
      return (
        <Button variant="secondary" onClick={() => setConfiguring("slack")}>{t("teamAlerts.chooseChannel")}</Button>
      );
    }
    const canReconnect = telegram ? state.available : state.mode === "app" && slackApp;
    return (
      <>
        {state.disabled_reason && canReconnect && connectButton(t("teamAlerts.reconnect"))}
        <Button variant="secondary" onClick={() => setConfiguring(state.channel)}>{t("teamAlerts.configure")}</Button>
        <Toggle
          checked={state.enabled && data.plan_allowed}
          disabled={working || (!data.plan_allowed && !state.enabled)}
          aria-label={interpolate(t("teamAlerts.enableFor"), { channel: name })}
          onCheckedChange={(value) => void setEnabled(state.channel, value)}
        />
      </>
    );
  };

  return (
    <>
      <Group label={t("teamAlerts.group")}>
        {[data.telegram, data.slack].map((state) => {
          const line = statusLine(t, state, data.plan_allowed, state.channel === waiting);
          return (
            <Row
              key={state.channel}
              leading={<IntegrationLogo name={state.channel} />}
              label={t(`teamAlerts.${state.channel}`)}
              help={t(state.channel === "telegram" ? "teamAlerts.telegramIdle" : "teamAlerts.slackIdle")}
              description={(line.text || line.problem) && (
                <>
                  {line.text}
                  {line.problem && <span className="ars-row-problem" role="status">{line.problem}</span>}
                </>
              )}
            >
              <div className="ars-ctl">{controls(state)}</div>
            </Row>
          );
        })}
      </Group>
      {/* Under the rows: above them it pushed this column's heading below the one beside it. */}
      {!data.plan_allowed && <PlanLock plan="enterprise" text={t("planLock.teamAlerts")} testId="team-alerts-plan-note" />}

      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t(linkSlack ? "teamAlerts.slackConnectTitle" : "teamAlerts.connectTitle")}</DialogTitle>
            <DialogDescription>{t(linkSlack ? "teamAlerts.slackConnectBody" : "teamAlerts.connectBody")}</DialogDescription>
          </DialogHeader>
          {expired || !link ? (
            <p className="ars-alert" role="status">{t("teamAlerts.connectExpired")}</p>
          ) : (
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <a href={link.link} target="_blank" rel="noopener noreferrer">
                    {t(linkSlack ? "teamAlerts.slackConnectOpen" : "teamAlerts.connectOpen")}
                  </a>
                </Button>
                {link.group_link && (
                  <Button asChild variant="secondary">
                    <a href={link.group_link} target="_blank" rel="noopener noreferrer">{t("teamAlerts.connectGroup")}</a>
                  </Button>
                )}
              </div>
              <ConsentWaiting text={t(linkSlack ? "teamAlerts.slackConnectWaiting" : "teamAlerts.connectWaiting")} />
              <p className="text-xs text-muted-foreground">
                {t(linkSlack ? "teamAlerts.slackConnectExpires" : "teamAlerts.connectExpires")}
              </p>
            </div>
          )}
          {(expired || !link) && (
            <DialogFooter>
              <Button disabled={busy !== null} onClick={startLink}>
                {busy !== null && <Loader2 className="size-4 animate-spin" />}
                {t("teamAlerts.connectNew")}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      {configuring && (
        <ChannelSettings
          key={configuring}
          state={data[configuring]}
          events={data.events}
          planAllowed={data.plan_allowed}
          onSaved={(state) => {
            setChannel(state);
            setConfiguring(null);
          }}
          onDisconnected={() => {
            setConfiguring(null);
            load(true).catch(() => undefined);
          }}
          onClose={() => setConfiguring(null)}
        />
      )}
    </>
  );
}

interface ChannelSettingsProps {
  state: ChannelState;
  events: StaffAlerts["events"];
  planAllowed: boolean;
  onSaved: (state: ChannelState) => void;
  onDisconnected: () => void;
  onClose: () => void;
}

/** One channel's settings: what to alert about, what the message says, test and disconnect. */
function ChannelSettings({ state, events, planAllowed, onSaved, onDisconnected, onClose }: ChannelSettingsProps) {
  const { t } = useApp();
  const channel = state.channel;
  const slack = channel === "slack";
  // Slack through our app: a channel to choose. Otherwise Slack is a pasted webhook.
  const app = slack && state.mode === "app";
  const name = t(`teamAlerts.${channel}`);
  const [channels, setChannels] = useState<SlackChannel[] | null>(null);
  const [channelsFailed, setChannelsFailed] = useState(false);
  const [picked, setPicked] = useState("");
  /** The channel the alerts go to now, found by its name: the API gives no id. */
  const current = useRef("");
  const [chosen, setChosen] = useState<string[]>(state.events);
  const [details, setDetails] = useState(state.include_contact_details);
  const [minutes, setMinutes] = useState(String(state.reminder_minutes));
  const [webhook, setWebhook] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [working, setWorking] = useState<"save" | "test" | "disconnect" | null>(null);
  const [asking, setAsking] = useState(false);
  const [undelivered, setUndelivered] = useState<Delivery[]>([]);

  useEffect(() => {
    if (!state.connected) return;
    let live = true;
    apiFetch<{ items: Delivery[] }>("/staff-alerts/deliveries?failed=1&limit=20", { cache: "reload" })
      .then((result) => live && setUndelivered((result.items || []).filter((item) => item.channel === channel).slice(0, 5)))
      .catch(() => undefined); // The list is extra: the settings work without it.
    return () => {
      live = false;
    };
  }, [state.connected, channel]);

  const loadChannels = useCallback(async () => {
    setChannelsFailed(false);
    try {
      const result = await apiFetch<{ items: SlackChannel[] }>("/staff-alerts/slack/channels", { cache: "reload" });
      const items = result.items || [];
      setChannels(items);
      current.current = items.find((item) => `#${item.name}` === state.target)?.id || "";
      setPicked((chosenNow) => (items.some((item) => item.id === chosenNow) ? chosenNow : current.current));
    } catch {
      setChannelsFailed(true);
    }
  }, [state.target]);

  useEffect(() => {
    if (app) void loadChannels();
  }, [app, loadChannels]);

  const label = (id: string) => {
    const own = t(`teamAlerts.events.${id}`);
    return own !== `teamAlerts.events.${id}` ? own : events.find((event) => event.id === id)?.label || id;
  };

  async function save() {
    const typed = webhook.trim();
    if (slack && !app && (typed || !state.connected) && !SLACK_WEBHOOK.test(typed)) {
      setProblem(t("teamAlerts.webhookInvalid"));
      return;
    }
    if (app && state.needs_channel && !picked) {
      setProblem(t("teamAlerts.channelMissing"));
      return;
    }
    if (chosen.length === 0) {
      setProblem(t("teamAlerts.eventsNone"));
      return;
    }
    const body: Record<string, unknown> = {
      events: events.map((event) => event.id).filter((id) => chosen.includes(id)),
      include_contact_details: details,
      reminder_minutes: Math.max(0, Math.min(1440, Math.round(Number(minutes) || 0))),
    };
    if (slack && !app && typed) body.webhook_url = typed;
    if (app && picked && picked !== current.current) body.channel_id = picked;
    setProblem(null);
    setWorking("save");
    try {
      const saved = await apiFetch<ChannelState>(`/staff-alerts/${channel}`, { method: "PUT", body: JSON.stringify(body) });
      toast.success(t("teamAlerts.saved"));
      onSaved(saved);
    } catch (error) {
      setProblem(reason(t, error, t("teamAlerts.saveFailed")));
    } finally {
      setWorking(null);
    }
  }

  async function sendTest() {
    setProblem(null);
    setWorking("test");
    try {
      await apiFetch(`/staff-alerts/${channel}/test`, { method: "POST" });
      toast.success(t("teamAlerts.testSent"));
    } catch (error) {
      setProblem(reason(t, error, t("teamAlerts.testFailed")));
    } finally {
      setWorking(null);
    }
  }

  async function disconnect() {
    setProblem(null);
    setWorking("disconnect");
    try {
      await apiFetch(`/staff-alerts/${channel}`, { method: "DELETE" });
      toast.success(interpolate(t("teamAlerts.disconnected"), { channel: name }));
      onDisconnected();
    } catch (error) {
      setProblem(reason(t, error, interpolate(t("teamAlerts.disconnectFailed"), { channel: name })));
      setWorking(null);
    }
  }

  const id = `ar-team-alerts-${channel}`;
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !working) onClose(); }}>
      <DialogContent className="max-w-lg">
        {/* The webhook's steps are needed to set it up and stay in sight; what the dialog is for sits behind the "?". */}
        {slack && !state.connected ? (
          <DialogHeader>
            <DialogTitle>{interpolate(t("teamAlerts.settingsTitle"), { channel: name })}</DialogTitle>
            <DialogDescription>{t("teamAlerts.slackSetupDesc")}</DialogDescription>
          </DialogHeader>
        ) : (
          <DialogHeadingWithHelp title={interpolate(t("teamAlerts.settingsTitle"), { channel: name })} help={t("teamAlerts.settingsDesc")} />
        )}
        <form
          id={`${id}-form`}
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {app && (
            <div className="grid gap-2">
              <Label htmlFor={`${id}-channel`}>{t("teamAlerts.channelLabel")}</Label>
              <span className="flex items-center gap-2">
                <select
                  id={`${id}-channel`}
                  className={SELECT_CLASS}
                  value={picked}
                  disabled={!channels || channels.length === 0}
                  onChange={(event) => {
                    setPicked(event.target.value);
                    setProblem(null);
                  }}
                >
                  <option value="" disabled>{t("teamAlerts.channelPlaceholder")}</option>
                  {(channels || []).map((item) => (
                    <option key={item.id} value={item.id}>
                      #{item.name}{item.is_private ? ` (${t("teamAlerts.channelPrivate")})` : ""}
                    </option>
                  ))}
                </select>
                <Button type="button" variant="secondary" onClick={() => void loadChannels()}>
                  {t("teamAlerts.channelRefresh")}
                </Button>
              </span>
              <p className="text-xs text-muted-foreground" role={channelsFailed ? "alert" : undefined}>
                {channelsFailed
                  ? t("teamAlerts.channelLoadFailed")
                  : channels && channels.length === 0 ? t("teamAlerts.channelNone") : t("teamAlerts.channelHelp")}
              </p>
            </div>
          )}

          {slack && !app && (
            <div className="grid gap-2">
              <Label htmlFor={`${id}-webhook`}>{t("teamAlerts.webhookLabel")}</Label>
              <Input
                id={`${id}-webhook`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={webhook}
                placeholder={t("teamAlerts.webhookPlaceholder")}
                onChange={(event) => {
                  setWebhook(event.target.value);
                  setProblem(null);
                }}
              />
              <p className="text-xs text-muted-foreground">
                {state.connected && state.target
                  ? interpolate(t("teamAlerts.webhookSaved"), { hint: state.target })
                  : t("teamAlerts.webhookHelp")}
              </p>
            </div>
          )}

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">{t("teamAlerts.eventsLabel")}</legend>
            {events.map((event) => (
              <div key={event.id} className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-${event.id}`}
                  checked={chosen.includes(event.id)}
                  onCheckedChange={(value) => {
                    setChosen((current) => (value === true ? [...current, event.id] : current.filter((item) => item !== event.id)));
                    setProblem(null);
                  }}
                />
                <Label htmlFor={`${id}-${event.id}`} className="font-normal">{label(event.id)}</Label>
              </div>
            ))}
          </fieldset>

          {chosen.includes(HANDOFF) && (
            <div className="grid gap-2">
              <LabelWithHelp help={t("teamAlerts.reminderHint")} label={t("teamAlerts.reminderLabel")}>
                <Label htmlFor={`${id}-reminder`}>{t("teamAlerts.reminderLabel")}</Label>
              </LabelWithHelp>
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                <Input
                  id={`${id}-reminder`}
                  className="w-24"
                  type="number"
                  min="0"
                  max="1440"
                  step="1"
                  value={minutes}
                  onChange={(event) => setMinutes(event.target.value)}
                />
                {t("teamAlerts.reminderUnit")}
              </span>
            </div>
          )}

          <div className="grid gap-1">
            <div className="flex items-center justify-between gap-3">
              <LabelWithHelp help={interpolate(t("teamAlerts.detailsHint"), { channel: name })} label={t("teamAlerts.detailsLabel")}>
                <Label htmlFor={`${id}-details`}>{t("teamAlerts.detailsLabel")}</Label>
              </LabelWithHelp>
              <Toggle id={`${id}-details`} checked={details} onCheckedChange={setDetails} />
            </div>
          </div>

          {undelivered.length > 0 && (
            <div className="grid gap-1">
              <p className="text-sm font-medium">{t("teamAlerts.failedTitle")}</p>
              <ul className="grid gap-1 text-xs text-muted-foreground">
                {undelivered.map((item) => (
                  <li key={item.id}>
                    {label(item.event_type)}: {item.error || t(item.status === "retrying" ? "teamAlerts.failedRetrying" : "teamAlerts.failedGaveUp")}
                    {item.error && item.status === "retrying" ? ` (${t("teamAlerts.failedRetrying")})` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {problem && <p className="ar-field-error" role="alert">{problem}</p>}
        </form>
        {asking ? (
          <DisconnectConfirm
            text={interpolate(t("teamAlerts.disconnectConfirm"), { channel: name })}
            cancel={t("common.cancel")}
            disconnect={t("teamAlerts.disconnect")}
            disabled={working !== null}
            busy={working === "disconnect"}
            onCancel={() => setAsking(false)}
            onConfirm={() => void disconnect()}
          />
        ) : (
          <DialogFooter className="gap-2 sm:justify-between">
            <span className="flex flex-wrap gap-2">
              {state.connected && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!planAllowed || working !== null || Boolean(state.needs_channel)}
                    onClick={() => void sendTest()}
                  >
                    {working === "test" && <Loader2 className="size-4 animate-spin" />}
                    {t("teamAlerts.test")}
                  </Button>
                  <Button type="button" variant="ghost" disabled={working !== null} onClick={() => setAsking(true)}>
                    {t("teamAlerts.disconnect")}
                  </Button>
                </>
              )}
            </span>
            <Button type="submit" form={`${id}-form`} disabled={working !== null}>
              {working === "save" && <Loader2 className="size-4 animate-spin" />}
              {t("teamAlerts.save")}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
