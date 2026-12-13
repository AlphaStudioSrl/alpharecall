import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { apiFetch, errorText } from "@/admin/lib/api";
import { LabelWithHelp } from "@/admin/components/shared/help-tooltip";
import { ConfirmDialog, type ConfirmRequest } from "@/admin/components/conversions/parts";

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

function clampWhole(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

/** The draft as saved: the two numbers inside their limits, whatever is typed. */
function withinLimits(config: WooCommerceConfig): WooCommerceConfig {
  return {
    ...config,
    default_page_size: clampWhole(config.default_page_size, LIMITS.default_page_size.min, LIMITS.default_page_size.max, defaults.default_page_size),
    cache_ttl_seconds: clampWhole(config.cache_ttl_seconds, LIMITS.cache_ttl_seconds.min, LIMITS.cache_ttl_seconds.max, defaults.cache_ttl_seconds),
  };
}

/**
 * A whole number field that can be emptied while typing: it used to snap an
 * empty field back to 1 or 30 at once, so a value could not be retyped. The
 * number is kept inside its limits when the field is left.
 */
function NumberField({ id, min, max, value, onChange }: { id: string; min: number; max: number; value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((current) => (Number(current) === value && current.trim() !== "" ? current : String(value)));
  }, [value]);
  return (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={text}
      onChange={(event) => {
        const raw = event.target.value;
        setText(raw);
        if (raw.trim() !== "" && Number.isFinite(Number(raw))) onChange(Number(raw));
      }}
      onBlur={() => {
        const next = clampWhole(text.trim() === "" ? Number.NaN : Number(text), min, max, value);
        setText(String(next));
        if (next !== value) onChange(next);
      }}
    />
  );
}

export function WooCommerceSetup({ locale, connection, loading, onConnectionChange }: Props) {
  const en = locale === "en";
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
      toast.success(en ? "WooCommerce settings saved." : "Impostazioni WooCommerce salvate.");
    } catch (cause) {
      fail(cause, en ? "Couldn't save your settings." : "Non è stato possibile salvare le impostazioni.");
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
      toast.success(en ? "Store API access is working." : "Il collegamento con il negozio funziona.");
    } catch (cause) {
      fail(cause, en ? "The connection test didn't work." : "Il test della connessione non è riuscito.");
    } finally {
      setBusy(null);
    }
  };

  const sync = async () => {
    setBusy("sync");
    try {
      await apiFetch("/integrations/woocommerce/sync", { method: "POST" });
      setSyncStatus(await apiFetch<SyncStatus>("/integrations/woocommerce/sync-status"));
      toast.success(en ? "Product sync started." : "Sincronizzazione dei prodotti avviata.");
    } catch (cause) {
      fail(cause, en ? "Couldn't start the product sync." : "Non è stato possibile avviare la sincronizzazione.");
    } finally {
      setBusy(null);
    }
  };

  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const confirmT = (key: string) => (key === "common.cancel" ? (en ? "Cancel" : "Annulla") : "");
  const askDisconnect = () => setConfirm({
    title: en ? "Disconnect WooCommerce?" : "Scollegare WooCommerce?",
    description: en
      ? "The assistant stops reading products and orders, and events still waiting to be sent are cleared. Your store and its orders are not touched."
      : "L'assistente smette di leggere prodotti e ordini e gli eventi ancora in attesa di invio vengono cancellati. Il negozio e i suoi ordini non vengono toccati.",
    confirmLabel: en ? "Disconnect" : "Scollega",
    run: disconnect,
  });
  const confirmDialog = <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} t={confirmT} />;

  const disconnect = async () => {
    setBusy("disconnect");
    try {
      const result = await apiFetch<WooCommerceConnection>("/integrations/woocommerce", { method: "DELETE" });
      onConnectionChange(result);
      setSyncStatus(null);
      toast.success(en ? "WooCommerce disconnected." : "WooCommerce scollegato.");
    } catch (cause) {
      fail(cause, en ? "Couldn't disconnect." : "Non è stato possibile scollegare.");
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
    return <div className="min-h-32 animate-pulse rounded-lg bg-muted" aria-label={en ? "Loading your WooCommerce settings" : "Carico le impostazioni di WooCommerce"} />;
  }

  if (!connection?.plugin_detected) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm" role="alert">
        <p className="font-medium text-destructive">{en ? "WooCommerce isn't active" : "WooCommerce non è attivo"}</p>
        <p className="mt-1 text-muted-foreground">
          {en ? "Install and activate WooCommerce on this WordPress site, then reopen this panel." : "Installa e attiva WooCommerce su questo sito WordPress, poi riapri questo pannello."}
        </p>
        {connection?.config.enabled ? (
          <Button className="mt-4 min-h-11" variant="destructive" disabled={busy !== null} onClick={askDisconnect}>
            {busy === "disconnect" ? (en ? "Disconnecting..." : "Disconnessione...") : (en ? "Disconnect" : "Scollega")}
          </Button>
        ) : null}
        {confirmDialog}
      </div>
    );
  }

  const switches: Array<[keyof WooCommerceConfig, string, string]> = [
    ["enabled", en ? "Enable WooCommerce" : "Abilita WooCommerce", en ? "Turns on the connector, with automatic retries." : "Attiva il collegamento con il negozio."],
    ["sync_products", en ? "Product catalog sync" : "Sincronizzazione catalogo", en ? "Indexes your public products and keeps them up to date." : "Legge i prodotti pubblicati e li tiene aggiornati."],
    ["sync_order_events", en ? "Privacy-safe order events" : "Eventi ordine senza dati personali", en ? "Only sends the order status and summary totals." : "Invia solo lo stato dell'ordine e i totali riepilogativi."],
    ["order_lookup", en ? "Order status with verification" : "Stato ordine con verifica", en ? "Shows the order and its shipment to a signed-in customer, or to anyone who confirms the code sent to the e-mail of the purchase." : "Mostra ordine e spedizione al cliente che ha fatto l'accesso, o a chi conferma il codice ricevuto all'e-mail dell'acquisto."],
    ["coupon_validation", en ? "Coupon validation" : "Verifica coupon", en ? "Checks in WooCommerce, in real time, whether a coupon is valid." : "Controlla in tempo reale su WooCommerce se un coupon è valido."],
    ["cart_links", en ? "Safe cart links" : "Link sicuri al carrello", en ? "Creates links the customer confirms, without touching anyone's cart on the server." : "Il visitatore conferma prima di aggiungere i prodotti al carrello."],
  ];

  return (
    <div className="space-y-5">
      <div className="grid gap-3 rounded-lg border bg-muted/30 p-4 text-sm sm:grid-cols-2">
        <div><span className="text-muted-foreground">{en ? "Store" : "Negozio"}</span><p className="break-all font-medium">{connection.store_url}</p></div>
        <div><span className="text-muted-foreground">WooCommerce</span><p className="font-medium">{connection.plugin_version || "-"}</p></div>
        <div><span className="text-muted-foreground">{en ? "Published products" : "Prodotti pubblicati"}</span><p className="font-medium">{connection.product_count}</p></div>
        <div><span className="text-muted-foreground">{en ? "Waiting to send" : "In attesa di invio"}</span><p className="font-medium">{connection.queue_count}</p></div>
      </div>

      <div className="space-y-3">
        {switches.map(([key, label, description]) => (
          <div key={key} className="flex min-h-11 items-center justify-between gap-4 rounded-lg border p-3">
            <LabelWithHelp help={description} label={label}><Label htmlFor={`woo-${key}`}>{label}</Label></LabelWithHelp>
            <Switch
              id={`woo-${key}`}
              checked={Boolean(draft[key])}
              disabled={busy !== null}
              onCheckedChange={(checked) => setDraft((current) => ({ ...current, [key]: checked }))}
            />
          </div>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="woo-page-size">{en ? "Products per answer" : "Prodotti per risposta"}</Label>
          <NumberField id="woo-page-size" {...LIMITS.default_page_size} value={draft.default_page_size} onChange={(value) => setDraft((current) => ({ ...current, default_page_size: value }))} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="woo-cache-ttl">{en ? "Live data cache (seconds)" : "Ogni quanto rileggere prezzi e disponibilità (secondi)"}</Label>
          <NumberField id="woo-cache-ttl" {...LIMITS.cache_ttl_seconds} value={draft.cache_ttl_seconds} onChange={(value) => setDraft((current) => ({ ...current, cache_ttl_seconds: value }))} />
        </div>
      </div>

      {(connection.last_error || syncStatus?.last_sync_status) && (
        <div className="rounded-lg border p-3 text-xs" role={connection.last_error ? "alert" : "status"}>
          {connection.last_error ? <p className="text-destructive">{connection.last_error}</p> : null}
          {syncStatus?.last_sync_status ? <p>{syncStatusText(syncStatus, en)}</p> : null}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy !== null} onClick={() => void save()}>{busy === "save" ? (en ? "Saving..." : "Salvataggio...") : (en ? "Save settings" : "Salva impostazioni")}</Button>
        <Button className="min-h-11" variant="outline" disabled={busy !== null} onClick={() => void test()}>{busy === "test" ? (en ? "Testing..." : "Test...") : (en ? "Test connection" : "Prova il collegamento")}</Button>
        <Button className="min-h-11" variant="outline" disabled={busy !== null || !draft.enabled || !draft.sync_products} onClick={() => void sync()}>{busy === "sync" ? (en ? "Starting..." : "Avvio...") : (en ? "Sync products" : "Sincronizza prodotti")}</Button>
        {connection.config.enabled ? (
          <Button className="min-h-11" variant="destructive" disabled={busy !== null} onClick={askDisconnect}>{busy === "disconnect" ? (en ? "Disconnecting..." : "Disconnessione...") : (en ? "Disconnect" : "Scollega")}</Button>
        ) : null}
      </div>
      {confirmDialog}
    </div>
  );
}

/** The last catalog sync as the owner reads it: "Catalogo sincronizzato: 6 prodotti, oggi alle 21:04". */
function syncStatusText(status: SyncStatus, en: boolean): string {
  const count = status.last_sync_product_count ?? 0;
  const products = en ? `${count} ${count === 1 ? "product" : "products"}` : `${count} ${count === 1 ? "prodotto" : "prodotti"}`;
  if (status.last_sync_status === "syncing") return en ? "Syncing the catalog..." : "Sincronizzazione del catalogo in corso...";
  if (status.last_sync_status === "failed") {
    return en ? "The last catalog sync didn't finish. Try again in a few minutes." : "L'ultima sincronizzazione del catalogo non è riuscita. Riprova tra qualche minuto.";
  }
  const when = status.last_sync_at ? new Date(status.last_sync_at) : null;
  const at = when && !Number.isNaN(when.getTime())
    ? when.toLocaleString(en ? "en" : "it", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";
  if (en) return `Catalog synced: ${products}${at ? `, ${at}` : ""}.`;
  return `Catalogo sincronizzato: ${products}${at ? `, ${at}` : ""}.`;
}
