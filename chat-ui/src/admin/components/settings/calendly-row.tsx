import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { interpolate } from "@/admin/lib/i18n";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Loader2 } from "@/components/icons";
import { Row, Status } from "@/admin/components/shared/kit";
import {
  ConnectionActions, ConsentWaiting, RowLoadFailed, RowLoading, SELECT_CLASS, openConsentTab, reason, useConsentWatch,
} from "./integration-row-shared";
import "./impostazioni.css";
import { IntegrationLogo } from "./integration-logos";
import { DialogHeadingWithHelp } from "@/admin/components/shared/dialog-heading";

/** The connection as the API gives it (app/integrations/calendly_schemas.py); never the token. */
export interface CalendlyConnection {
  status: string;
  connected: boolean;
  auth_kind: "oauth" | "personal";
  account_name?: string | null;
  event_type_uri?: string | null;
  event_type_name?: string | null;
  event_type_duration_minutes?: number | null;
  /** True when Calendly also tells us about bookings made on Calendly itself (paid Calendly plans). */
  webhook_connected: boolean;
  last_error?: string | null;
}

/** GET /integrations/calendly. */
export interface CalendlyState {
  /** False: the service has not switched Calendly on yet ("In arrivo"). */
  available: boolean;
  /** The service has our Calendly app, the one way to connect. False: still "In arrivo". */
  oauth_available: boolean;
  connected: boolean;
  connection: CalendlyConnection | null;
}

interface EventType {
  uri: string;
  name: string;
  duration_minutes: number;
  active?: boolean;
}

/** Only Calendly's own consent page is opened. */
const CONSENT_PAGE = /^https:\/\/(auth\.)?calendly\.com\//;

/**
 * Calendly in Avanzate > Integrazioni: one row that says whether bookings from
 * the chat go to the business's Calendly, and a dialog to connect it. One way
 * in: "Collega Calendly" opens Calendly's consent page for our Calendly app,
 * and the dialog waits for the answer. Nothing is pasted, no token is seen.
 * While the service keeps Calendly switched off, or has no Calendly app yet,
 * the row only says "In arrivo".
 */
export function CalendlyRow() {
  const { t } = useApp();
  const [state, setState] = useState<CalendlyState | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  // Read by the loader, which must stay the same function for the poll.
  const live = useRef({ waiting, t });
  live.current = { waiting, t };

  const load = useCallback(
    () => apiFetch<CalendlyState>("/integrations/calendly", { cache: "reload" }).then((next) => {
      setState(next);
      if (next.connected && live.current.waiting) {
        setWaiting(false);
        toast.success(live.current.t("calendly.connected"));
      }
    }),
    [],
  );
  const read = useCallback(() => {
    setFailed(false);
    load().catch(() => setFailed(true));
  }, [load]);
  useEffect(read, [read]);
  useConsentWatch(waiting, open, () => void load().catch(() => undefined));

  if (!state) {
    return failed
      ? <RowLoadFailed name="calendly" label="Calendly" onRetry={read} />
      : <RowLoading name="calendly" label="Calendly" />;
  }

  if (!state.available || (!state.oauth_available && !state.connected)) {
    return (
      <Row leading={<IntegrationLogo name="calendly" />} label="Calendly" help={t("calendly.soonBody")}>
        <span className="ars-soon" data-testid="calendly-soon">{t("calendly.soon")}</span>
      </Row>
    );
  }

  const connection = state.connected ? state.connection : null;
  const on = Boolean(connection && connection.status === "enabled");
  const account = connection?.account_name || "Calendly";
  // What it does is the help; the row's line is only the state of a connection.
  const description = !connection
    ? null
    : on && connection.event_type_name
      ? interpolate(t("calendly.connectedTo"), { account, event: connection.event_type_name })
      : interpolate(t("calendly.paused"), { account });

  return (
    <>
      <Row
        leading={<IntegrationLogo name="calendly" />}
        label="Calendly"
        help={t("calendly.idle")}
        description={connection &&
          <>
            {description}
            {/* The stored reason is the API's own English: the owner reads what it means. */}
            {connection?.last_error && (
              <span className="ars-row-problem" role="status">{t("calendly.lastError")}</span>
            )}
          </>
        }
      >
        <div className="ars-ctl">
          {on && <Status tone="accent">{t("advancedPage.active")}</Status>}
          <Button variant="secondary" onClick={() => setOpen(true)}>
            {connection ? t("calendly.manage") : t("calendly.connect")}
          </Button>
        </div>
      </Row>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeadingWithHelp title="Calendly" help={t("calendly.dialogDesc")} />
          {connection ? (
            <Connected
              connection={connection}
              onChange={(next) => setState({ ...state, connection: next })}
              onDisconnected={() => {
                setState({ ...state, connected: false, connection: null });
                setOpen(false);
              }}
            />
          ) : (
            <Connect waiting={waiting} onWaiting={() => setWaiting(true)} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Connect({ waiting, onWaiting }: { waiting: boolean; onWaiting: () => void }) {
  const { t } = useApp();
  const [busy, setBusy] = useState(false);
  /** The consent page's address when the browser blocked its tab: a link the owner presses is never blocked. */
  const [link, setLink] = useState("");

  async function startOauth() {
    const tab = openConsentTab();
    setBusy(true);
    try {
      const made = await apiFetch<{ authorization_url: string }>("/integrations/calendly/oauth/start", { method: "POST" });
      if (!CONSENT_PAGE.test(made.authorization_url)) throw new Error("unexpected address");
      if (tab) tab.location.href = made.authorization_url;
      else setLink(made.authorization_url);
      onWaiting();
    } catch (error) {
      tab?.close();
      toast.error(reason(error, t("calendly.oauthFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{t("calendly.oauthIntro")}</p>
      {waiting && <ConsentWaiting text={t("calendly.oauthWaiting")} />}
      <div className="flex justify-end">
        {link ? (
          <Button asChild>
            <a href={link} target="_blank" rel="noopener noreferrer">{t("calendly.oauthLink")}</a>
          </Button>
        ) : (
          <Button disabled={busy} onClick={() => void startOauth()}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {t(waiting ? "calendly.oauthOpen" : "calendly.oauthButton")}
          </Button>
        )}
      </div>
    </div>
  );
}

function Connected({
  connection,
  onChange,
  onDisconnected,
}: {
  connection: CalendlyConnection;
  onChange: (connection: CalendlyConnection) => void;
  onDisconnected: () => void;
}) {
  const { t } = useApp();
  const id = useId();
  const [types, setTypes] = useState<EventType[] | null>(null);
  const [typesFailed, setTypesFailed] = useState(false);
  const [busy, setBusy] = useState<"save" | "test" | "disconnect" | null>(null);

  useEffect(() => {
    let live = true;
    apiFetch<{ event_types: EventType[] }>("/integrations/calendly/event-types", { cache: "reload" })
      .then((result) => live && setTypes((result.event_types || []).filter((type) => type.active !== false)))
      .catch(() => live && setTypesFailed(true));
    return () => {
      live = false;
    };
  }, []);

  async function choose(uri: string) {
    setBusy("save");
    try {
      onChange(await apiFetch<CalendlyConnection>("/integrations/calendly", {
        // A connection the server paused stays paused: choosing an event type is not switching it on.
        method: "PUT", body: JSON.stringify({ enabled: connection.status !== "disabled", event_type_uri: uri }),
      }));
      toast.success(t("calendly.saved"));
    } catch (error) {
      toast.error(reason(error, t("calendly.saveFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test");
    try {
      const result = await apiFetch<{ ok: boolean; message: string }>("/integrations/calendly/test", { method: "POST" });
      if (!result.ok) throw new Error("not ok");
      toast.success(result.message);
    } catch (error) {
      toast.error(reason(error, t("calendly.testFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    setBusy("disconnect");
    try {
      await apiFetch("/integrations/calendly", { method: "DELETE" });
      toast.success(t("calendly.disconnected"));
      onDisconnected();
    } catch (error) {
      toast.error(reason(error, t("calendly.disconnectFailed")));
      setBusy(null);
    }
  }

  // The chosen type stays listed even when Calendly no longer returns it.
  const current = connection.event_type_uri || "";
  const options = types && current && !types.some((type) => type.uri === current)
    ? [{ uri: current, name: connection.event_type_name || current, duration_minutes: connection.event_type_duration_minutes || 0 }, ...types]
    : types;

  return (
    <div className="grid gap-4">
      <dl className="grid gap-1 text-sm">
        <dt className="text-muted-foreground">{t("calendly.account")}</dt>
        <dd className="font-medium">{connection.account_name || "Calendly"}</dd>
      </dl>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-type`}>{t("calendly.eventType")}</Label>
        {typesFailed ? (
          <p className="ars-alert" role="status">{t("calendly.eventTypesFailed")}</p>
        ) : (
          <select
            id={`${id}-type`}
            className={SELECT_CLASS}
            value={current}
            disabled={!options || busy !== null}
            onChange={(event) => void choose(event.target.value)}
          >
            {(options || (current ? [{ uri: current, name: connection.event_type_name || "", duration_minutes: connection.event_type_duration_minutes || 0 }] : [])).map((type) => (
              <option key={type.uri} value={type.uri}>
                {type.duration_minutes
                  ? interpolate(t("calendly.eventTypeOption"), { name: type.name, minutes: String(type.duration_minutes) })
                  : type.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="grid gap-1 text-sm text-muted-foreground">
        <p>{t(connection.webhook_connected ? "calendly.withWebhook" : "calendly.noWebhook")}</p>
        <p>{t("calendly.googleNote")}</p>
      </div>
      <ConnectionActions
        labels={{
          test: t("calendly.test"), disconnect: t("calendly.disconnect"),
          confirm: t("calendly.disconnectConfirm"), cancel: t("common.cancel"),
        }}
        busy={busy === "save" ? null : busy}
        onTest={() => void test()}
        onDisconnect={() => void disconnect()}
      />
    </div>
  );
}
