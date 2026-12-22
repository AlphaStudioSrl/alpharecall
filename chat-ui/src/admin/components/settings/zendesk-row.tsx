import { LabelWithHelp } from "@/admin/components/shared/help-tooltip";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { interpolate } from "@/admin/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Loader2 } from "@/components/icons";
import { Row, Status, Toggle } from "@/admin/components/shared/kit";
import {
  ConnectionActions, ConsentWaiting, RowLoadFailed, RowLoading, SELECT_CLASS, openConsentTab, reason, useConsentWatch,
} from "./integration-row-shared";
import "./impostazioni.css";
import { IntegrationLogo } from "./integration-logos";
import { DialogHeadingWithHelp } from "@/admin/components/shared/dialog-heading";

type Priority = "low" | "normal" | "high" | "urgent";
const PRIORITIES: Priority[] = ["low", "normal", "high", "urgent"];
const HANDOFF = "escalation.created";
const CONTACT = "contact.created";

/** The connection as the API gives it (app/integrations/zendesk_schemas.py); never the secret. */
export interface ZendeskConnection {
  status: string;
  connected: boolean;
  auth_kind: "oauth" | "client";
  subdomain?: string | null;
  account_url?: string | null;
  events: string[];
  default_priority: Priority;
  /** Both true: Zendesk tells us about replies and solved tickets. */
  webhook_connected: boolean;
  trigger_connected: boolean;
  last_error?: string | null;
}

/** GET /integrations/zendesk. */
export interface ZendeskState {
  /** False: the service has not switched Zendesk on yet ("In arrivo"). */
  available: boolean;
  /** The service has the global client Zendesk approved for us, the one way to connect. False: still "In arrivo". */
  oauth_available: boolean;
  connected: boolean;
  connection: ZendeskConnection | null;
}

/** Only a Zendesk account's own address is opened for consent. */
const CONSENT_PAGE = /^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.zendesk\.com\//;
const host = (connection: ZendeskConnection) =>
  (connection.account_url || "").replace(/^https:\/\//, "").replace(/\/$/, "")
  || (connection.subdomain ? `${connection.subdomain}.zendesk.com` : "Zendesk");

/**
 * Zendesk in Avanzate > Integrazioni: one row that says whether a request for
 * a person becomes a ticket, and a dialog to connect it. One way in: the
 * account's name and "Collega Zendesk", which opens that account's consent
 * page for the client Zendesk approved for us; the dialog waits for the
 * answer. No identifier or secret is pasted. While the service keeps Zendesk
 * switched off, or has no approved client yet, the row only says "In arrivo".
 */
export function ZendeskRow() {
  const { t } = useApp();
  const [state, setState] = useState<ZendeskState | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  // Read by the loader, which must stay the same function for the poll.
  const live = useRef({ waiting, t });
  live.current = { waiting, t };

  const load = useCallback(
    () => apiFetch<ZendeskState>("/integrations/zendesk", { cache: "reload" }).then((next) => {
      setState(next);
      if (next.connected && live.current.waiting) {
        setWaiting(false);
        toast.success(live.current.t("zendesk.connected"));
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
      ? <RowLoadFailed name="zendesk" label="Zendesk" onRetry={read} />
      : <RowLoading name="zendesk" label="Zendesk" />;
  }

  if (!state.available || (!state.oauth_available && !state.connected)) {
    return (
      <Row leading={<IntegrationLogo name="zendesk" />} label="Zendesk" help={t("zendesk.soonBody")}>
        <span className="ars-soon" data-testid="zendesk-soon">{t("zendesk.soon")}</span>
      </Row>
    );
  }

  const connection = state.connected ? state.connection : null;
  const on = Boolean(connection && connection.status === "enabled");
  // What it does is the help; the row's line is only the state of a connection.
  const description = !connection
    ? null
    : interpolate(t(on ? "zendesk.connectedTo" : "zendesk.paused"), { account: host(connection) });

  return (
    <>
      <Row
        leading={<IntegrationLogo name="zendesk" />}
        label="Zendesk"
        help={t("zendesk.idle")}
        description={connection &&
          <>
            {description}
            {/* The stored reason is the API's own English: the owner reads what it means. */}
            {connection?.last_error && (
              <span className="ars-row-problem" role="status">{t("zendesk.lastError")}</span>
            )}
          </>
        }
      >
        <div className="ars-ctl">
          {on && <Status tone="accent">{t("advancedPage.active")}</Status>}
          <Button variant="secondary" onClick={() => setOpen(true)}>
            {connection ? t("zendesk.manage") : t("zendesk.connect")}
          </Button>
        </div>
      </Row>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeadingWithHelp title="Zendesk" help={t("zendesk.dialogDesc")} />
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
  const id = useId();
  const [subdomain, setSubdomain] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The consent page's address when the browser blocked its tab, as in Calendly's row. */
  const [link, setLink] = useState("");

  async function startOauth() {
    const name = subdomain.trim();
    if (!name) {
      setProblem(t("zendesk.subdomainMissing"));
      return;
    }
    const tab = openConsentTab();
    setBusy(true);
    setProblem(null);
    try {
      const made = await apiFetch<{ authorization_url: string }>("/integrations/zendesk/oauth/start", {
        method: "POST", body: JSON.stringify({ subdomain: name }),
      });
      if (!CONSENT_PAGE.test(made.authorization_url)) throw new Error("unexpected address");
      if (tab) tab.location.href = made.authorization_url;
      else setLink(made.authorization_url);
      onWaiting();
    } catch (error) {
      tab?.close();
      // A name Zendesk does not know is a slip in this field, said next to it.
      setProblem(reason(error, t("zendesk.oauthFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void startOauth();
      }}
    >
      <p className="text-sm text-muted-foreground">{t("zendesk.oauthIntro")}</p>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-subdomain`}>{t("zendesk.subdomainLabel")}</Label>
        <Input
          id={`${id}-subdomain`}
          autoComplete="off"
          spellCheck={false}
          placeholder="nomeazienda"
          value={subdomain}
          aria-invalid={problem ? true : undefined}
          aria-describedby={`${id}-subdomain-note`}
          onChange={(event) => { setSubdomain(event.target.value); setProblem(null); setLink(""); }}
        />
        {problem
          ? <small id={`${id}-subdomain-note`} className="ar-field-error" role="alert">{problem}</small>
          : <small id={`${id}-subdomain-note`} className="text-xs text-muted-foreground">{t("zendesk.subdomainHelp")}</small>}
      </div>
      {waiting && <ConsentWaiting text={t("zendesk.oauthWaiting")} />}
      <div className="flex justify-end">
        {link ? (
          <Button asChild>
            <a href={link} target="_blank" rel="noopener noreferrer">{t("zendesk.oauthLink")}</a>
          </Button>
        ) : (
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {t(waiting ? "zendesk.oauthOpen" : "zendesk.oauthButton")}
          </Button>
        )}
      </div>
    </form>
  );
}

function Connected({
  connection,
  onChange,
  onDisconnected,
}: {
  connection: ZendeskConnection;
  onChange: (connection: ZendeskConnection) => void;
  onDisconnected: () => void;
}) {
  const { t } = useApp();
  const id = useId();
  const [busy, setBusy] = useState<"save" | "test" | "disconnect" | null>(null);
  const contact = connection.events.includes(CONTACT);

  async function save(change: { contact?: boolean; priority?: Priority }) {
    setBusy("save");
    try {
      onChange(await apiFetch<ZendeskConnection>("/integrations/zendesk", {
        method: "PUT",
        body: JSON.stringify({
          // A connection the server paused stays paused: a setting is not a switch.
          enabled: connection.status !== "disabled",
          events: change.contact ?? contact ? [HANDOFF, CONTACT] : [HANDOFF],
          default_priority: change.priority ?? connection.default_priority,
        }),
      }));
    } catch (error) {
      toast.error(reason(error, t("zendesk.saveFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test");
    try {
      const result = await apiFetch<{ ok: boolean; message: string }>("/integrations/zendesk/test", { method: "POST" });
      if (!result.ok) throw new Error("not ok");
      toast.success(result.message);
    } catch (error) {
      toast.error(reason(error, t("zendesk.testFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    setBusy("disconnect");
    try {
      await apiFetch("/integrations/zendesk", { method: "DELETE" });
      toast.success(t("zendesk.disconnected"));
      onDisconnected();
    } catch (error) {
      toast.error(reason(error, t("zendesk.disconnectFailed")));
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-4">
      <dl className="grid gap-1 text-sm">
        <dt className="text-muted-foreground">{t("zendesk.account")}</dt>
        <dd className="font-medium">{host(connection)}</dd>
      </dl>
      <div className="flex items-start justify-between gap-4">
        <LabelWithHelp help={t("zendesk.contactToggleDesc")} label={t("zendesk.contactToggle")}>
          <span className="text-sm font-medium" id={`${id}-contact`}>{t("zendesk.contactToggle")}</span>
        </LabelWithHelp>
        <Toggle
          checked={contact}
          disabled={busy !== null}
          aria-label={t("zendesk.contactToggle")}
          onCheckedChange={(value) => void save({ contact: value })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-priority`}>{t("zendesk.priority")}</Label>
        <select
          id={`${id}-priority`}
          className={SELECT_CLASS}
          value={connection.default_priority}
          disabled={busy !== null}
          onChange={(event) => void save({ priority: event.target.value as Priority })}
        >
          {PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>{t(`zendesk.priorities.${priority}`)}</option>
          ))}
        </select>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(connection.webhook_connected && connection.trigger_connected ? "zendesk.withWebhook" : "zendesk.noWebhook")}
      </p>
      <ConnectionActions
        labels={{
          test: t("zendesk.test"), disconnect: t("zendesk.disconnect"),
          confirm: t("zendesk.disconnectConfirm"), cancel: t("common.cancel"),
        }}
        busy={busy === "save" ? null : busy}
        onTest={() => void test()}
        onDisconnect={() => void disconnect()}
      />
    </div>
  );
}
