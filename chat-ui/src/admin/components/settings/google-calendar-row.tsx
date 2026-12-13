import { useEffect, useRef, useState } from "react";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { interpolate } from "@/admin/lib/i18n";
import { NavLink, useNavIntent } from "@/admin/lib/nav-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "@/components/icons";
import { Row, Status } from "@/admin/components/shared/kit";
import {
  GoogleCalendarSetup,
  type GoogleCalendarConnection,
} from "@/admin/components/integrations/google-calendar-setup";
import {
  googleCalendarErrorCopy,
  useGoogleCalendarConnect,
  useGoogleCalendarReturn,
} from "@/admin/components/integrations/use-google-calendar-connect";
import { IntegrationLogo } from "./integration-logos";
import "./impostazioni.css";

/**
 * Google Calendar in Integrazioni e canali: one row that says where the chat's
 * appointments go, and a dialog to connect it, choose the calendar and the
 * bookable hours, test and disconnect (as Calendly's row). The one place the
 * calendar is connected from: Strumenti, Agenda and Oggi only show its state
 * and open this row (nav intent "google-calendar").
 */
export function GoogleCalendarRow() {
  const { t, lang, settings } = useApp();
  const en = lang === "en";
  const [connection, setConnection] = useState<GoogleCalendarConnection | null>(null);
  const [loading, setLoading] = useState(true);
  // Back from Google in this tab (popups blocked): the address carries the outcome, the dialog shows it.
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).has("google_calendar"));
  const rowRef = useRef<HTMLDivElement>(null);
  const { connect, connecting } = useGoogleCalendarConnect({ en, onConnected: setConnection });
  useGoogleCalendarReturn({ en, onConnected: setConnection });

  useEffect(() => {
    let alive = true;
    apiFetch<GoogleCalendarConnection>("/integrations/google-calendar")
      .then((current) => alive && setConnection(current && typeof current === "object" ? current : null))
      .catch(() => alive && setConnection(null))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  // Oggi > "Collega Google Calendar", Agenda and Strumenti: show the row and open its dialog.
  useNavIntent("google-calendar", () => {
    setOpen(true);
    // The wrapper has no box of its own (display: contents): scroll to the row inside it.
    window.requestAnimationFrame(() => rowRef.current?.firstElementChild?.scrollIntoView?.({ block: "center" }));
  });

  if (loading) return null;

  // AlphaRecall has no Google OAuth client yet: nothing the owner can do here.
  if (!connection?.connected && connection?.oauth_ready === false) {
    return (
      <Row leading={<IntegrationLogo name="google-calendar" />} label="Google Calendar" description={t("gcalRow.soonBody")}>
        <span className="ars-chip" data-testid="gcal-soon">{t("gcalRow.soon")}</span>
      </Row>
    );
  }

  const connected = Boolean(connection?.connected);
  const problem = connected && connection!.error_code ? googleCalendarErrorCopy(connection!.error_code, en) : null;
  const live = connected && connection!.status === "enabled" && !problem;
  const tools = ((settings.tenant_settings || {}) as { enabled_tools?: Record<string, boolean> }).enabled_tools || {};
  const toolOff = tools.appointment === false;

  return (
    <>
      <div ref={rowRef} className="ars-row-anchor" data-testid="gcal-row">
        <Row
          leading={<IntegrationLogo name="google-calendar" />}
          label="Google Calendar"
          help={t("advancedPage.calendarDesc")}
          description={connected && (
            problem
              ? <span className="ars-row-problem" role="status">{t(problem.reconnect ? "gcalRow.needsReconnect" : "gcalRow.problem")}</span>
              : live
                ? interpolate(t("gcalRow.live"), { name: connection!.calendar_name || "Google Calendar" })
                : t("gcalRow.paused")
          )}
        >
          <div className="ars-ctl">
            {live && <Status tone="accent">{t("advancedPage.active")}</Status>}
            <Button variant="secondary" onClick={() => setOpen(true)}>
              {t(!connected ? "gcalRow.connect" : problem?.reconnect ? "gcalRow.reconnect" : "gcalRow.manage")}
            </Button>
          </div>
        </Row>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className={connected ? "ars-gcal max-h-[90vh] overflow-y-auto sm:max-w-2xl" : "ars-gcal max-h-[90vh] overflow-y-auto sm:max-w-lg"}
          // The first control is a "?" whose tooltip would open with the dialog: focus the dialog itself.
          onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}
        >
          <DialogHeader>
            <DialogTitle>Google Calendar</DialogTitle>
            <DialogDescription>{t("gcalRow.dialogDesc")}</DialogDescription>
          </DialogHeader>
          {/* The calendar only matters while the assistant books: say so where it is managed. */}
          {toolOff && (
            <p className="ars-alert ars-alert-warn" role="status">
              <span className="ars-alert-body">
                {t("gcalRow.toolOff")}
                <NavLink to="assistente/strumenti" className="ars-link">{t("gcalRow.openTools")}</NavLink>
              </span>
            </p>
          )}
          {connected ? (
            <GoogleCalendarSetup
              locale={en ? "en" : "it"}
              connection={connection}
              loading={false}
              onChange={(next) => {
                setConnection(next);
                if (!next) setOpen(false);
              }}
            />
          ) : (
            <div className="grid gap-4">
              <p className="text-sm text-muted-foreground">{t("gcalRow.intro")}</p>
              <p className="text-sm text-muted-foreground">{t("gcalRow.after")}</p>
              <div className="flex justify-end">
                <Button onClick={connect} disabled={connecting}>
                  {connecting && <Loader2 className="size-4 animate-spin" />}
                  {t(connecting ? "gcalRow.waiting" : "gcalRow.connectButton")}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
