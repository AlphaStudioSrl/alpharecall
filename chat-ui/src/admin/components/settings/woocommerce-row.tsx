import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, useNavIntent } from "@/admin/lib/nav-context";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Row, Status } from "@/admin/components/shared/kit";
import { WooCommerceSetup, type WooCommerceConnection } from "@/admin/components/integrations/woocommerce-setup";
import { IntegrationLogo } from "./integration-logos";
import { RowLoadFailed, RowLoading } from "./integration-row-shared";

/**
 * WooCommerce in Integrazioni e canali: one row that says whether the store is
 * connected and opens the connection and the catalogue. What the assistant does
 * with the store (orders, coupons, cart links) is chosen in Strumenti.
 * The row is not shown on a site without WooCommerce, unless the connection
 * was left on there and has to be switched off.
 */
export function WooCommerceRow() {
  const { t, lang } = useApp();
  const [connection, setConnection] = useState<WooCommerceConnection | null>(null);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const [open, setOpen] = useState(false);
  // Strumenti's "Configura" lands on the dialog, not only on the page that has it.
  useNavIntent("woocommerce", () => setOpen(true));

  const read = useCallback(() => {
    setFailed(false);
    apiFetch<WooCommerceConnection>("/integrations/woocommerce")
      .then((current) => alive.current && setConnection(current))
      .catch(() => alive.current && setFailed(true));
  }, []);
  useEffect(() => {
    alive.current = true;
    read();
    return () => {
      alive.current = false;
    };
  }, [read]);

  if (!connection) {
    // Until the state is read, only a site that runs WooCommerce has a row to expect here.
    if (!window.AlphaRecallAdmin?.storeActive) return null;
    return failed
      ? <RowLoadFailed name="woocommerce" label="WooCommerce" onRetry={read} />
      : <RowLoading name="woocommerce" label="WooCommerce" controlHeight={36} />;
  }
  if (!connection.plugin_detected && !connection.config.enabled) return null;

  const on = connection.plugin_detected && connection.config.enabled;
  return (
    <>
      <Row
        leading={<IntegrationLogo name="woocommerce" />}
        label="WooCommerce"
        help={t("advancedPage.wooDesc")}
      >
        {on && <Status tone="accent">{t("advancedPage.active")}</Status>}
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {on ? t("advancedPage.wooManage") : t("advancedPage.wooSetUp")}
        </Button>
      </Row>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
          // The first control is the link to Strumenti mid-sentence (and the setup's "?" tooltips
          // follow): focus the dialog itself, as Google Calendar's does.
          onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}
        >
          <DialogHeader>
            <DialogTitle>WooCommerce</DialogTitle>
            <DialogDescription>
              {t("advancedPage.wooDialogDesc")}{" "}
              <NavLink to="assistente/strumenti" className="font-medium text-ink underline underline-offset-4">{t("advancedPage.wooTools")}</NavLink>
            </DialogDescription>
          </DialogHeader>
          <WooCommerceSetup
            locale={lang === "en" ? "en" : "it"}
            connection={connection}
            loading={false}
            onConnectionChange={(next) => next && setConnection(next)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
