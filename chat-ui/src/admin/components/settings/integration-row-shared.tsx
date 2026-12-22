import { useEffect, useState } from "react";
import { useApp } from "@/admin/app-context";
import { ApiRequestError } from "@/admin/lib/rate-limit";
import { Row } from "@/admin/components/shared/kit";
import { Button } from "@/components/ui/button";
import { Loader2 } from "@/components/icons";
import { IntegrationLogo, type IntegrationName } from "./integration-logos";
import "./impostazioni.css";

/** The native select of every integration dialog, on the same fill as the Input beside it. */
export const SELECT_CLASS =
  "flex min-h-11 w-full min-w-0 rounded-md border-0 bg-muted text-foreground px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

/** What the API said went wrong, in its own (Italian) words; else the screen's sentence. */
export function reason(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError && error.status >= 400 && error.status < 600 && error.message) return error.message;
  return fallback;
}

/** The wait for a consent given on the provider's page: the spinner sits on the sentence's first line. */
export function ConsentWaiting({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-2 text-sm text-muted-foreground" role="status">
      <Loader2 className="mt-[calc((1lh_-_16px)/2)] size-4 shrink-0 animate-spin" aria-hidden="true" />
      {text}
    </p>
  );
}

/** A service's row while its state is read: its place is kept, so nothing below moves when the answer comes. */
export function RowLoading({ name, label, controlHeight = 21 }: {
  name: IntegrationName;
  label: string;
  /** The height of what the row usually ends with: "In arrivo" (21) or a button (36). */
  controlHeight?: number;
}) {
  return (
    <Row leading={<IntegrationLogo name={name} />} label={label}>
      <span
        className="ars-skel"
        style={{ width: 72, height: controlHeight, flex: "none", background: "var(--ar-fill-2)" }}
        aria-hidden="true"
        data-testid="row-loading"
      />
    </Row>
  );
}

/** A service whose state could not be read: it stays in the list, says so and can be read again. */
export function RowLoadFailed({ name, label, onRetry }: { name: IntegrationName; label: string; onRetry: () => void }) {
  const { t } = useApp();
  return (
    <Row
      leading={<IntegrationLogo name={name} />}
      label={label}
      description={<span role="status">{t("integrationsPage.loadFailed")}</span>}
    >
      <Button variant="secondary" onClick={onRetry}>{t("common.retry")}</Button>
    </Row>
  );
}

/** While the provider's consent page is open in another tab: read the state again every few seconds. */
export function usePoll(active: boolean, read: () => void, everyMs = 3000) {
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(read, everyMs);
    return () => window.clearInterval(timer);
    // `read` is the caller's stable loader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, everyMs]);
}

/**
 * The wait for a consent given in another tab: the state is read every few seconds while the dialog is open
 * and, with the dialog closed, each time the owner comes back to this window.
 */
export function useConsentWatch(waiting: boolean, open: boolean, read: () => void) {
  usePoll(waiting && open, read);
  useEffect(() => {
    if (!waiting || open) return;
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
    // `read` is the caller's stable loader, as in usePoll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, open]);
}

/**
 * An empty tab for a provider's consent page, opened inside the click: opened after the request for the
 * address, Safari blocks it. Null when the browser blocked it all the same: show the address as a link then.
 */
export function openConsentTab(): Window | null {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  return tab;
}

/** "Scollegare ...?" with the way out, in place of the buttons that led there: read aloud, with the focus on "Annulla". */
export function DisconnectConfirm({ text, cancel, disconnect, disabled, busy, onCancel, onConfirm }: {
  text: string;
  cancel: string;
  disconnect: string;
  disabled: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="grid gap-3">
      <p className="text-sm" role="alert">{text}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" autoFocus disabled={disabled} onClick={onCancel}>{cancel}</Button>
        <Button type="button" variant="destructive" disabled={disabled} onClick={onConfirm}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {disconnect}
        </Button>
      </div>
    </div>
  );
}

/** Test and disconnect, the last line of a connected integration. Disconnecting asks first. */
export function ConnectionActions({
  labels,
  busy,
  onTest,
  onDisconnect,
}: {
  labels: { test: string; disconnect: string; confirm: string; cancel: string };
  busy: "test" | "disconnect" | null;
  onTest: () => void;
  onDisconnect: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <DisconnectConfirm
        text={labels.confirm}
        cancel={labels.cancel}
        disconnect={labels.disconnect}
        disabled={busy !== null}
        busy={busy === "disconnect"}
        onCancel={() => setAsking(false)}
        onConfirm={onDisconnect}
      />
    );
  }
  return (
    <div className="flex flex-wrap justify-between gap-2">
      <Button variant="ghost" disabled={busy !== null} onClick={() => setAsking(true)}>{labels.disconnect}</Button>
      <Button variant="secondary" disabled={busy !== null} onClick={onTest}>
        {busy === "test" && <Loader2 className="size-4 animate-spin" />}
        {labels.test}
      </Button>
    </div>
  );
}
