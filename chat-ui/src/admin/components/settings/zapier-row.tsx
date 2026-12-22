import { useCallback, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { formatDateTime } from "@/admin/lib/datetime";
import { interpolate } from "@/admin/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ExternalLink, Loader2 } from "@/components/icons";
import { Row, Status, Tag, type Tone } from "@/admin/components/shared/kit";
import { DisconnectConfirm, RowLoadFailed, RowLoading, reason } from "./integration-row-shared";
import { copyText } from "./privacy-policy-text";
import {
  appLink, canResend, deliveryKind, deliveryProblem, previousTokenUntil, rowKind, triggerKey, zapsByTrigger,
  type DeliveryKind, type ZapDelivery, type ZapierConnection, type ZapierState, type ZapierZap,
} from "./zapier-model";
import "./impostazioni.css";
import { IntegrationLogo } from "./integration-logos";
import { DialogHeadingWithHelp } from "@/admin/components/shared/dialog-heading";

const DELIVERIES_SHOWN = 10;
const KIND_TONE: Record<DeliveryKind, Tone> = {
  delivered: "accent", skipped: "mute", failed: "red", retrying: "warn", pending: "mute",
};

type T = (key: string) => string;

/** "Nuovo contatto" for lead.created; an event this screen does not know keeps its own name. */
function triggerName(t: T, eventType: string): string {
  const key = triggerKey(eventType);
  return key ? t(`zapier.triggers.${key}`) : eventType;
}

/**
 * Zapier in Avanzate > Integrazioni: one row and a dialog. The site gets a
 * token of its own for Zapier (shown once, then only replaceable), and the
 * dialog lists the Zaps that listen, by trigger, and what was sent to them.
 * A Zap's callback address never reaches this screen. While the service keeps
 * Zapier switched off, or our app is not on Zapier yet, the row only says
 * "In arrivo".
 */
export function ZapierRow() {
  const { t } = useApp();
  const [state, setState] = useState<ZapierState | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  // The token as it was answered once; gone when the dialog closes.
  const [freshToken, setFreshToken] = useState<string | null>(null);

  const load = useCallback(
    () => apiFetch<ZapierState>("/integrations/zapier", { cache: "reload" }).then(setState),
    [],
  );
  const read = useCallback(() => {
    setFailed(false);
    load().catch(() => setFailed(true));
  }, [load]);
  useEffect(read, [read]);

  const kind = rowKind(state);
  if (kind === "loading" || !state) {
    return failed
      ? <RowLoadFailed name="zapier" label="Zapier" onRetry={read} />
      : <RowLoading name="zapier" label="Zapier" />;
  }

  if (kind === "soon") {
    return (
      <Row leading={<IntegrationLogo name="zapier" />} label="Zapier" help={t("zapier.soonBody")}>
        <span className="ars-soon" data-testid="zapier-soon">{t("zapier.soon")}</span>
      </Row>
    );
  }

  const connection = kind === "idle" ? null : state.connection;
  const active = connection?.active_subscriptions_count ?? 0;
  // What it does is the help; the row's line is only the state of a connection.
  const description = kind === "idle"
    ? null
    : kind === "paused"
      ? t("zapier.paused")
      : active === 0
        ? t("zapier.onNone")
        : active === 1
          ? t("zapier.onOne")
          : interpolate(t("zapier.onMany"), { n: active });

  function close(next: boolean) {
    setOpen(next);
    if (!next) setFreshToken(null);
  }

  return (
    <>
      <Row leading={<IntegrationLogo name="zapier" />} label="Zapier" help={t("zapier.idle")} description={description}>
        <div className="ars-ctl">
          {kind === "on" && <Status tone="accent">{t("advancedPage.active")}</Status>}
          <Button variant="secondary" onClick={() => setOpen(true)}>
            {connection ? t("zapier.manage") : t("zapier.connect")}
          </Button>
        </div>
      </Row>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeadingWithHelp title="Zapier" help={t("zapier.dialogDesc")} />
          {connection ? (
            <Connected
              connection={connection}
              appUrl={appLink(state.app_url)}
              freshToken={freshToken}
              onToken={(next) => {
                setFreshToken(next.api_token || null);
                setState({ ...state, connected: true, connection: { ...next, api_token: null } });
              }}
              onChange={(next) => setState({ ...state, connection: { ...next, api_token: null } })}
              onCounts={(count) => setState((current) => current && current.connection
                ? { ...current, connection: { ...current.connection, active_subscriptions_count: count } }
                : current)}
              onDisconnected={() => {
                setState({ ...state, connected: false, connection: null });
                close(false);
              }}
            />
          ) : (
            <Connect
              appUrl={appLink(state.app_url)}
              onToken={(next) => {
                setFreshToken(next.api_token || null);
                setState({ ...state, connected: true, connection: { ...next, api_token: null } });
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function AppLink({ url }: { url: string | null }) {
  const { t } = useApp();
  if (!url) return null;
  return (
    <a className="inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4" href={url} target="_blank" rel="noopener noreferrer">
      {t("zapier.openApp")}
      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
    </a>
  );
}

function Connect({ appUrl, onToken }: { appUrl: string | null; onToken: (connection: ZapierConnection) => void }) {
  const { t } = useApp();
  const [busy, setBusy] = useState(false);

  async function generate() {
    setBusy(true);
    try {
      onToken(await apiFetch<ZapierConnection>("/integrations/zapier/token", { method: "POST" }));
    } catch (error) {
      toast.error(reason(error, t("zapier.generateFailed")));
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <h3 className="text-sm font-medium">{t("zapier.stepsTitle")}</h3>
        <ol className="grid list-decimal gap-1 pl-5 text-sm text-muted-foreground">
          <li>{t("zapier.step1")}</li>
          <li>{t("zapier.step2")}</li>
          <li>{t("zapier.step3")}</li>
        </ol>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AppLink url={appUrl} />
        <Button className="ml-auto" disabled={busy} onClick={() => void generate()}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {t("zapier.generate")}
        </Button>
      </div>
    </div>
  );
}

function Connected({
  connection,
  appUrl,
  freshToken,
  onToken,
  onChange,
  onCounts,
  onDisconnected,
}: {
  connection: ZapierConnection;
  appUrl: string | null;
  freshToken: string | null;
  onToken: (connection: ZapierConnection) => void;
  onChange: (connection: ZapierConnection) => void;
  onCounts: (active: number) => void;
  onDisconnected: () => void;
}) {
  const { t } = useApp();
  const id = useId();
  const [zaps, setZaps] = useState<ZapierZap[] | null>(null);
  const [zapsFailed, setZapsFailed] = useState(false);
  const [deliveries, setDeliveries] = useState<ZapDelivery[] | null>(null);
  const [deliveriesFailed, setDeliveriesFailed] = useState(false);
  const [asking, setAsking] = useState<"rotate" | "disconnect" | null>(null);
  const [busy, setBusy] = useState<"rotate" | "revoke" | "pause" | "disconnect" | null>(null);
  // "Disattiva subito il codice attuale": the replaced token stops now, not in 24 hours (a leaked one).
  const [revokeNow, setRevokeNow] = useState(false);
  const [resending, setResending] = useState<number | null>(null);
  const paused = connection.status !== "enabled";
  const previousUntil = previousTokenUntil(connection);

  const readLists = useCallback(() => {
    apiFetch<{ items: ZapierZap[] }>("/integrations/zapier/zaps", { cache: "reload" })
      .then((result) => {
        const items = result.items || [];
        setZaps(items);
        setZapsFailed(false);
        onCounts(items.filter((zap) => zap.status === "enabled").length);
      })
      .catch(() => setZapsFailed(true));
    apiFetch<{ items: ZapDelivery[] }>(`/integrations/zapier/deliveries?limit=${DELIVERIES_SHOWN}`, { cache: "reload" })
      .then((result) => {
        setDeliveries((result.items || []).slice(0, DELIVERIES_SHOWN));
        setDeliveriesFailed(false);
      })
      .catch(() => setDeliveriesFailed(true));
    // `onCounts` only writes the row's count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(readLists, [readLists]);

  async function copy() {
    if (!freshToken) return;
    if (await copyText(freshToken)) toast.success(t("zapier.copied"));
    else toast.error(t("zapier.copyFailed"));
  }

  async function rotate() {
    setBusy("rotate");
    try {
      onToken(await apiFetch<ZapierConnection>(
        "/integrations/zapier/token",
        revokeNow ? { method: "POST", body: JSON.stringify({ revoke_previous: true }) } : { method: "POST" },
      ));
      setAsking(null);
      setRevokeNow(false);
    } catch (error) {
      toast.error(reason(error, t("zapier.generateFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function revokePrevious() {
    setBusy("revoke");
    try {
      onChange(await apiFetch<ZapierConnection>("/integrations/zapier/token/previous", { method: "DELETE" }));
      toast.success(t("zapier.previousRevoked"));
    } catch (error) {
      toast.error(reason(error, t("zapier.previousRevokeFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function setEnabled(enabled: boolean) {
    setBusy("pause");
    try {
      onChange(await apiFetch<ZapierConnection>("/integrations/zapier", { method: "PUT", body: JSON.stringify({ enabled }) }));
      toast.success(t(enabled ? "zapier.resumedToast" : "zapier.pausedToast"));
      readLists();
    } catch (error) {
      toast.error(reason(error, t("zapier.pauseFailed")));
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    setBusy("disconnect");
    try {
      await apiFetch("/integrations/zapier", { method: "DELETE" });
      toast.success(t("zapier.disconnected"));
      onDisconnected();
    } catch (error) {
      toast.error(reason(error, t("zapier.disconnectFailed")));
      setBusy(null);
    }
  }

  async function resend(delivery: ZapDelivery) {
    setResending(delivery.id);
    try {
      const after = await apiFetch<ZapDelivery>(`/integrations/zapier/deliveries/${delivery.id}/replay`, { method: "POST" });
      setDeliveries((current) => (current || []).map((item) => (item.id === after.id ? after : item)));
      if (deliveryKind(after) === "delivered") toast.success(t("zapier.resent"));
      else toast.error(t("zapier.resendStillFailed"));
    } catch (error) {
      toast.error(reason(error, t("zapier.resendFailed")));
    } finally {
      setResending(null);
    }
  }

  const groups = zaps ? zapsByTrigger(zaps) : [];

  return (
    <div className="grid gap-5">
      <section className="grid gap-2" aria-labelledby={`${id}-token`}>
        {freshToken ? (
          <>
            <Label id={`${id}-token`} htmlFor={`${id}-token-field`}>{t("zapier.tokenLabel")}</Label>
            <div className="flex gap-2">
              <Input
                id={`${id}-token-field`}
                className="ars-mono min-w-0 flex-1"
                readOnly
                value={freshToken}
                onFocus={(event) => event.currentTarget.select()}
                data-testid="zapier-token"
              />
              <Button variant="secondary" onClick={() => void copy()}>{t("zapier.copy")}</Button>
            </div>
            <p className="text-xs text-muted-foreground">{t("zapier.tokenOnce")}</p>
          </>
        ) : asking === "rotate" ? (
          <div className="grid gap-3">
            <p id={`${id}-token`} className="text-sm" role="alert">{t("zapier.rotateConfirm")}</p>
            <div className="flex items-start gap-2">
              <Checkbox
                id={`${id}-revoke-now`}
                checked={revokeNow}
                disabled={busy !== null}
                onCheckedChange={(value) => setRevokeNow(value === true)}
              />
              <Label htmlFor={`${id}-revoke-now`} className="font-normal leading-snug">{t("zapier.rotateRevokeNow")}</Label>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" autoFocus disabled={busy !== null} onClick={() => { setAsking(null); setRevokeNow(false); }}>{t("common.cancel")}</Button>
              <Button disabled={busy !== null} onClick={() => void rotate()}>
                {busy === "rotate" && <Loader2 className="size-4 animate-spin" />}
                {t("zapier.rotateDo")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <h3 id={`${id}-token`} className="text-sm font-medium">{t("zapier.tokenLabel")}</h3>
            <p className="text-sm text-muted-foreground">{t("zapier.tokenHidden")}</p>
            <div>
              <Button variant="secondary" disabled={busy !== null || asking !== null} onClick={() => setAsking("rotate")}>
                {t("zapier.rotate")}
              </Button>
            </div>
          </>
        )}
        {previousUntil && asking !== "rotate" && (
          <div className="flex flex-wrap items-center justify-between gap-2" data-testid="zapier-previous-token">
            <p className="text-sm text-muted-foreground">
              {interpolate(t("zapier.previousUntil"), { time: formatDateTime(previousUntil) })}
            </p>
            <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void revokePrevious()}>
              {busy === "revoke" && <Loader2 className="size-4 animate-spin" />}
              {t("zapier.previousRevoke")}
            </Button>
          </div>
        )}
        <AppLink url={appUrl} />
      </section>

      {paused && <p className="ars-alert ars-alert-warn" role="status">{t("zapier.pausedNote")}</p>}

      <section className="grid gap-2" aria-labelledby={`${id}-zaps`}>
        <h3 id={`${id}-zaps`} className="text-sm font-medium">{t("zapier.zapsTitle")}</h3>
        {zapsFailed ? (
          <p className="ars-alert" role="status">{t("zapier.zapsFailed")}</p>
        ) : zaps === null ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("zapier.zapsEmpty")}</p>
        ) : (
          <ul className="grid gap-1.5 text-sm" data-testid="zapier-zaps">
            {groups.map((group) => (
              <li key={group.eventType} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="min-w-0 break-words">{triggerName(t, group.eventType)}</span>
                <span className="text-muted-foreground">
                  {[
                    group.active === 1 ? t("zapier.zapActiveOne") : group.active > 1 ? interpolate(t("zapier.zapActiveMany"), { n: group.active }) : "",
                    group.paused ? interpolate(t("zapier.zapPaused"), { n: group.paused }) : "",
                    group.stopped === 1 ? t("zapier.zapStoppedOne") : group.stopped > 1 ? interpolate(t("zapier.zapStoppedMany"), { n: group.stopped }) : "",
                  ].filter(Boolean).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-2" aria-labelledby={`${id}-deliveries`}>
        <h3 id={`${id}-deliveries`} className="text-sm font-medium">{t("zapier.deliveriesTitle")}</h3>
        {deliveriesFailed ? (
          <p className="ars-alert" role="status">{t("zapier.deliveriesFailed")}</p>
        ) : deliveries === null ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
        ) : deliveries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("zapier.deliveriesEmpty")}</p>
        ) : (
          <ul className="grid gap-3 text-sm" data-testid="zapier-deliveries">
            {deliveries.map((delivery) => {
              const kind = deliveryKind(delivery);
              const problem = deliveryProblem(delivery);
              const note = problem
                ? interpolate(t(problem.key), problem.vars)
                : kind === "skipped"
                  ? t(delivery.skipped === "test" ? "zapier.skippedTest" : "zapier.skippedUnavailable")
                  : "";
              return (
                <li key={delivery.id} className="grid gap-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="min-w-0 break-words">{triggerName(t, delivery.event_type)}</span>
                    <Tag tone={KIND_TONE[kind]}>{t(`zapier.kind.${kind}`)}</Tag>
                  </div>
                  <div className="flex items-start justify-between gap-3 text-xs text-muted-foreground">
                    <span className="min-w-0 flex-1 break-words">{[formatDateTime(delivery.created_at), note].filter(Boolean).join(" · ")}</span>
                    {canResend(delivery) && (
                      <Button className="shrink-0" variant="secondary" size="sm" disabled={resending !== null || paused} onClick={() => void resend(delivery)}>
                        {resending === delivery.id && <Loader2 className="size-4 animate-spin" />}
                        {t("zapier.resend")}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {asking === "disconnect" ? (
        <DisconnectConfirm
          text={t("zapier.disconnectConfirm")}
          cancel={t("common.cancel")}
          disconnect={t("zapier.disconnect")}
          disabled={busy !== null}
          busy={busy === "disconnect"}
          onCancel={() => setAsking(null)}
          onConfirm={() => void disconnect()}
        />
      ) : (
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="ghost" disabled={busy !== null || asking !== null} onClick={() => setAsking("disconnect")}>{t("zapier.disconnect")}</Button>
          <Button variant="secondary" disabled={busy !== null || asking !== null} onClick={() => void setEnabled(paused)}>
            {busy === "pause" && <Loader2 className="size-4 animate-spin" />}
            {t(paused ? "zapier.resume" : "zapier.pause")}
          </Button>
        </div>
      )}
    </div>
  );
}
