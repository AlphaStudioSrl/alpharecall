<?php
/**
 * Shop nudges (0.5.0): a proactive message of the widget on a product page or when the visitor has
 * something in the cart. Off by default; the owner switches each one on in Personalizzazione > Invito
 * and may rewrite its sentence ({prodotto} and {carrello} stand for the product's name and the cart).
 * No model call writes a nudge.
 *
 * The page carries only what is the same for every visitor (the sentences, the wait, the product of the
 * page), so it stays cacheable: the cart is the visitor's own and the widget reads it from WooCommerce's
 * Store API when the nudge is due (chat-ui/src/lib/shop-nudge.ts, where the limits live: one proactive
 * message a visit, 24 hours of quiet after it, never over an open chat). Never on the checkout, an order
 * page or the account: nobody is interrupted while paying.
 */

if (!defined("ABSPATH")) {
    exit;
}

class AlphaRecall_Shop_Nudge
{
    public const DEFAULT_CART_TEXT = "Hai ancora {carrello} nel carrello. Posso aiutarti a completare l'ordine?";
    public const DEFAULT_PRODUCT_TEXT = "Stai guardando {prodotto}. Hai domande su varianti, disponibilità o spedizione?";
    public const TEXT_MAX = 200;
    /** Seconds on the page before a nudge: [min, max, default]. */
    public const DELAY = [10, 120, 30];
    private const KEYS = ["shop_nudge_cart", "shop_nudge_cart_text", "shop_nudge_product", "shop_nudge_product_text", "shop_nudge_delay"];

    /** The nudge settings of a widget save; a setting the save leaves out keeps its stored value. */
    public static function sanitize(array $chat, array $current = []): array
    {
        $switch = static function (string $key) use ($chat, $current): bool {
            $value = array_key_exists($key, $chat) ? $chat[$key] : ($current[$key] ?? false);
            return filter_var($value, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE) === true;
        };
        $sentence = static function (string $key) use ($chat, $current): string {
            $value = array_key_exists($key, $chat) ? $chat[$key] : ($current[$key] ?? "");
            $value = is_string($value) ? sanitize_text_field($value) : "";
            return function_exists("mb_substr") ? mb_substr($value, 0, self::TEXT_MAX) : substr($value, 0, self::TEXT_MAX);
        };
        [$min, $max, $default] = self::DELAY;
        $delay = $default;
        foreach ([$chat["shop_nudge_delay"] ?? null, $current["shop_nudge_delay"] ?? null] as $candidate) {
            if (is_int($candidate) || is_float($candidate) || (is_string($candidate) && is_numeric(trim($candidate)))) {
                $delay = (int) max($min, min($max, round((float) $candidate)));
                break;
            }
        }
        return [
            "shop_nudge_cart" => $switch("shop_nudge_cart"),
            "shop_nudge_cart_text" => $sentence("shop_nudge_cart_text"),
            "shop_nudge_product" => $switch("shop_nudge_product"),
            "shop_nudge_product_text" => $sentence("shop_nudge_product_text"),
            "shop_nudge_delay" => $delay,
        ];
    }

    /** The widget config without the editor's nudge settings (the page gets `shopNudge` instead). */
    public static function strip(array $config): array
    {
        return array_diff_key($config, array_flip(self::KEYS));
    }

    /** True where WooCommerce is running: the editor shows the nudge settings only then. */
    public static function store_active(): bool
    {
        return class_exists("WooCommerce");
    }

    /**
     * What this page can show, or null: {delay, cart?: {text, url}, product?: {text, name}}.
     * The same for every visitor of the page.
     */
    public static function for_page(array $config): ?array
    {
        if (!self::store_active()) {
            return null;
        }
        $settings = self::sanitize($config, []);
        if (!$settings["shop_nudge_cart"] && !$settings["shop_nudge_product"]) {
            return null;
        }
        if (
            (function_exists("is_checkout") && is_checkout())
            || (function_exists("is_wc_endpoint_url") && is_wc_endpoint_url("order-received"))
            || (function_exists("is_account_page") && is_account_page())
        ) {
            return null;
        }
        $nudge = ["delay" => $settings["shop_nudge_delay"]];
        if ($settings["shop_nudge_cart"]) {
            $nudge["cart"] = [
                "text" => $settings["shop_nudge_cart_text"] !== "" ? $settings["shop_nudge_cart_text"] : self::DEFAULT_CART_TEXT,
                "url" => esc_url_raw(rest_url("wc/store/v1/cart")),
            ];
        }
        if ($settings["shop_nudge_product"] && function_exists("is_product") && is_product()) {
            $product = function_exists("wc_get_product") ? wc_get_product(get_queried_object_id()) : null;
            if (
                $product
                && $product->get_status() === "publish"
                && $product->get_catalog_visibility() !== "hidden"
                && (string) get_post_field("post_password", $product->get_id()) === ""
            ) {
                $name = sanitize_text_field((string) $product->get_name());
                if ($name !== "") {
                    $nudge["product"] = [
                        "text" => $settings["shop_nudge_product_text"] !== "" ? $settings["shop_nudge_product_text"] : self::DEFAULT_PRODUCT_TEXT,
                        "name" => $name,
                    ];
                }
            }
        }
        return count($nudge) > 1 ? $nudge : null;
    }
}
