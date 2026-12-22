import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { apiFetch, errorText } from "@/admin/lib/api";
import { createT, interpolate, plural, type TFunction } from "@/admin/lib/i18n";
import { LabelWithHelp } from "@/admin/components/shared/help-tooltip";
import { Toggle } from "@/admin/components/shared/kit";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";
import { NumberField, clampWhole } from "./number-field";

export type WooCommerceConnection = {
  slug: "woocommerce";
  status: string;
  plugin_detected: boolean;
  plugin_version: string | null;
  store_url: string;
  currency: string | null;
  hpos_enabled: boolean;
  product_count: number;
  config: WooCommerceConfig;
  queue_count: number;
  last_delivery_at: string | null;
  last_success_at: string | null;
  last_error_at: string | null;
  last_error: string | null;
  delivered_count: number;
  failed_count: number;
};

type WooCommerceConfig = {
  enabled: boolean;
  sync_products: boolean;
  sync_order_events: boolean;
  order_lookup: boolean;
  coupon_validation: boolean;
  cart_links: boolean;
  default_page_size: number;
  cache_ttl_seconds: number;
};

type SyncStatus = {
  last_sync_at: string | null;
  last_sync_status: string | null;
  last_sync_product_count: number | null;
};

type Props = {
  locale: "it" | "en";
  connection: WooCommerceConnection | null;
  loading: boolean;
  onConnectionChange: (connection: WooCommerceConnection | null) => void;
};

const defaults: WooCommerceConfig = {
  enabled: false,
  sync_products: true,
  sync_order_events: true,
  order_lookup: true,
  coupon_validation: true,
  cart_links: true,
  default_page_size: 10,
  cache_ttl_seconds: 300,
};

const LIMITS = {
  default_page_size: { min: 1, max: 100 },
  cache_ttl_seconds: { min: 30, max: 86400 },
} as const;

/** The draft as saved: the two numbers inside their limits, whatever is typed. */
function withinLimits(config: WooCommerceConfig): WooCommerceConfig {
  return {
    ...config,
    default_page_size: clampWhole(config.default_page_size, LIMITS.default_page_size.min, LIMITS.default_page_size.max, defaults.default_page_size),
    cache_ttl_seconds: clampWhole(config.cache_ttl_seconds, LIMITS.cache_ttl_seconds.min, LIMITS.cache_ttl_seconds.max, defaults.cache_ttl_seconds),
  };
}

export function WooCommerceSetup({ locale, connection, loading, onConnectionChange }: Props) {
  const t = useMemo(() => createT(locale), [locale]);
  const [draft, setDraft] = useState<WooCommerceConfig>(connection?.config || defaults);
  const [busy, setBusy] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);

  useEffect(() => setDraft(connection?.config || defaults), [connection]);

  useEffect(() => {
    if (!connection?.plugin_detected || !connection.config.enabled) return;
    void apiFetch<SyncStatus>("/integrations/woocommerce/sync-status")
      .then(setSyncStatus)
      .catch(() => undefined);
  }, [connection?.config.enabled, connection?.last_success_at]);

  const fail = (cause: unknown, fallback: string) => {
    toast.error(errorText(cause, fallback));
  };

  const save = async () => {
    setBusy("save");
    try {
      const result = await apiFetch<WooCommerceConnection>("/integrations/woocommerce", {
        method: "PUT",
        body: JSON.stringify(withinLimits(draft)),
      });
      onConnectionChange(result);
      toast.success(t("wooSetup.saved"));
    } catch (cause) {
      fail(cause, t("wooSetup.saveFailed"));
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      await apiFetch("/integrations/woocommerce/test", {
        method: "POST",
        body: JSON.stringify(withinLimits(draft)),
      });
      toast.success(t("wooSetup.testOk"));
    } catch (cause) {
      fail(cause, t("wooSetup.testFailed"));
    } finally {
      setBusy(null);
    }
  };

  const sync = async () => {
    setBusy("sync");
    try {
      await apiFetch("/integrations/woocommerce/sync", { method: "POST" });
      setSyncStatus(await apiFetch<SyncStatus>("/integrations/woocommerce/sync-status"));
      toast.success(t("wooSetup.syncStarted"));
    } catch (cause) {
      fail(cause, t("wooSetup.syncFailed"));
    } finally {
      setBusy(null);
    }
  };

  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const askDisconnect = () => setConfirm({
    title: t("wooSetup.disconnectTitle"),
    description: t("wooSetup.disconnectBody"),
    confirmLabel: t("wooSetup.disconnect"),
    run: disconnect,
  });
  const confirmDialog = <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={t} />;

  const disconnect = async () => {
    setBusy("disconnect");
    try {
      const result = await apiFetch<WooCommerceConnection>("/integrations/woocommerce", { method: "DELETE" });
      onConnectionChange(result);
      setSyncStatus(null);
      toast.success(t("wooSetup.disconnected"));
    } catch (cause) {
      fail(cause, t("wooSetup.disconnectFailed"));
    } finally {
      setBusy(null);
    }
  };

  // A sync runs in the background: follow it until it ends, so the line below
  // says "completata" without the owner reopening the panel.
  useEffect(() => {
    if (syncStatus?.last_sync_status !== "syncing") return;
    const timer = window.setTimeout(() => {
      apiFetch<SyncStatus>("/integrations/woocommerce/sync-status", { cache: "reload" })
        .then(setSyncStatus)
        .catch(() => undefined);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [syncStatus]);

  if (loading) {
    return <div className="min-h-32 animate-pulse rounded-lg bg-muted" aria-label={t("wooSetup.loading")} />;
  }

  if (!connection?.plugin_detected) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm" role="alert">
        <p className="font-medium text-destructive">{t("wooSetup.missingTitle")}</p>
        <p className="mt-1 text-muted-foreground">
          {t("wooSetup.missingBody")}
        </p>
        {connection?.config.enabled ? (
          <Button className="mt-4 min-h-11" variant="destructive" disabled={busy !== null} onClick={askDisconnect}>
            {busy === "disconnect" ? t("wooSetup.disconnecting") : t("wooSetup.disconnect")}
          </Button>
        ) : null}
        {confirmDialog}
      </div>
    );
  }

  // The connection and the catalogue only: what the assistant does with the
  // store (orders, coupons, cart links) is switched in Addestramento > Strumenti.
  // The other features stay as stored and are sent back unchanged.
  const switches: Array<[keyof WooCommerceConfig, string, string]> = [
    ["enabled", t("wooSetup.enable"), t("wooSetup.enableHelp")],
    ["sync_products", t("wooSetup.catalog"), t("wooSetup.catalogHelp")],
  ];

  // The sync runs on the saved settings: a switch not saved yet does not allow it.
  const canSync = connection.config.enabled && connection.config.sync_products;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 rounded-lg border bg-muted/30 p-4 text-sm sm:grid-cols-2">
        <div><span className="text-muted-foreground">{t("wooSetup.store")}</span><p className="break-all font-medium">{connection.store_url}</p></div>
        <div><span className="text-muted-foreground">WooCommerce</span><p className="font-medium">{connection.plugin_version || "-"}</p></div>
        <div><span className="text-muted-foreground">{t("wooSetup.products")}</span><p className="font-medium">{connection.product_count}</p></div>
        <div><span className="text-muted-foreground">{t("wooSetup.waiting")}</span><p className="font-medium">{connection.queue_count}</p></div>
      </div>

      <div className="space-y-3">
        {switches.map(([key, label, description]) => (
          <div key={key} className="flex min-h-11 items-center justify-between gap-4 rounded-lg border p-3">
            <LabelWithHelp help={description} label={label}><Label htmlFor={`woo-${key}`}>{label}</Label></LabelWithHelp>
            <Toggle
              id={`woo-${key}`}
              checked={Boolean(draft[key])}
              disabled={busy !== null}
              onCheckedChange={(checked) => setDraft((current) => ({ ...current, [key]: checked }))}
            />
          </div>
        ))}
      </div>

      {/* On the bottom line: the label with its "?" is taller than the other one. */}
      <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
        <div className="space-y-2">
          <Label htmlFor="woo-page-size">{t("wooSetup.pageSize")}</Label>
          <NumberField id="woo-page-size" {...LIMITS.default_page_size} value={draft.default_page_size} onChange={(value) => setDraft((current) => ({ ...current, default_page_size: value }))} />
        </div>
        <div className="space-y-2">
          <LabelWithHelp
            help={t("wooSetup.cacheHelp")}
            label={t("wooSetup.cache")}
          >
            <Label htmlFor="woo-cache-ttl">{t("wooSetup.cache")}</Label>
          </LabelWithHelp>
          <NumberField id="woo-cache-ttl" {...LIMITS.cache_ttl_seconds} value={draft.cache_ttl_seconds} onChange={(value) => setDraft((current) => ({ ...current, cache_ttl_seconds: value }))} />
        </div>
      </div>

      {/* The stored reason is the API's or cURL's own English: the owner reads what it means and that it is retried. */}
      {(connection.last_error || syncStatus?.last_sync_status) && (
        <div className="rounded-lg border p-3 text-xs" role={connection.last_error ? "alert" : "status"}>
          {connection.last_error ? <p className="text-destructive">{t("wooSetup.lastSendFailed")}</p> : null}
          {syncStatus?.last_sync_status ? <p>{syncStatusText(syncStatus, t, locale)}</p> : null}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy !== null} onClick={() => void save()}>{busy === "save" ? t("common.saving") : t("wooSetup.save")}</Button>
        <Button className="min-h-11" variant="outline" disabled={busy !== null} onClick={() => void test()}>{busy === "test" ? t("wooSetup.testing") : t("wooSetup.test")}</Button>
        <Button className="min-h-11" variant="outline" disabled={busy !== null || !canSync} onClick={() => void sync()}>{busy === "sync" ? t("wooSetup.starting") : t("wooSetup.sync")}</Button>
        {connection.config.enabled ? (
          <Button className="min-h-11 sm:ml-auto" variant="destructive" disabled={busy !== null} onClick={askDisconnect}>{busy === "disconnect" ? t("wooSetup.disconnecting") : t("wooSetup.disconnect")}</Button>
        ) : null}
      </div>
      {!canSync && draft.enabled && draft.sync_products ? (
        <p className="text-xs text-muted-foreground" role="status">{t("wooSetup.saveFirst")}</p>
      ) : null}
      {confirmDialog}
    </div>
  );
}

/** The last catalog sync as the owner reads it: "Catalogo sincronizzato: 6 prodotti, oggi alle 21:04". */
function syncStatusText(status: SyncStatus, t: TFunction, locale: "it" | "en"): string {
  if (status.last_sync_status === "syncing") return t("wooSetup.syncing");
  if (status.last_sync_status === "failed") return t("wooSetup.lastSyncFailed");
  const products = plural(t, "wooSetup.productOne", "wooSetup.productMany", status.last_sync_product_count ?? 0);
  const when = status.last_sync_at ? new Date(status.last_sync_at) : null;
  const at = when && !Number.isNaN(when.getTime())
    ? when.toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";
  return interpolate(t(at ? "wooSetup.syncedAt" : "wooSetup.synced"), { products, at });
}
