<?php
if (!defined("ABSPATH")) {
    exit;
}
/**
 * The cart in the chat (0.8.19). The widget adds products to the visitor's own WooCommerce cart through
 * WooCommerce's Store API, from the page (same site, their own cart cookie): prices, options, limits and
 * messages are the shop's, and the purchase goes on at the shop's own checkout. This class says where the
 * store is, tells the assistant what is in the cart, and counts what was added from the chat.
 */
class AlphaRecall_Shop_Cart
{
    /** Additions made from the chat: {day: {product id: additions}}, no visitor in it. Shown in Statistiche. */
    private const ADDS_OPTION = "alpharecall_chat_cart_adds";
    private const ADDS_DAYS = 400;
    private const ADDS_LOCK = "alpharecall_cart_adds";
    private const MAX_LINES = 50;
    /** WooCommerce's own cookie: set while the visitor's cart has something in it. */
    private const CART_COOKIE = "woocommerce_items_in_cart";

    public static function register(): void
    {
        add_action("woocommerce_add_to_cart", [self::class, "count_addition"], 10, 3);
    }

    /** WooCommerce is running, connected, and the cart tool is on in Strumenti. */
    private static function active(): bool
    {
        if (!class_exists("WooCommerce") || !class_exists("AlphaRecall_WooCommerce")) {
            return false;
        }
        $store = AlphaRecall_WooCommerce::get_instance();
        return $store->is_available() && $store->ability_enabled("cart_link");
    }

    /** What the widget needs to fill the cart from this page, or null. The same for every visitor. */
    public static function for_page(): ?array
    {
        if (!self::active() || (function_exists("is_checkout") && is_checkout())) {
            return null;
        }
        return [
            "api" => esc_url_raw(rest_url("wc/store/v1/")),
            "cart" => esc_url_raw(wc_get_cart_url()),
            "checkout" => esc_url_raw(wc_get_checkout_url()),
        ];
    }

    /** The visitor's cart for the assistant's answer to this message, or null when it is empty or the tool is off. */
    public static function for_turn(): ?array
    {
        if (empty($_COOKIE[self::CART_COOKIE]) || !self::active()) {
            return null;
        }
        // admin-ajax has the cart already; the REST fallback has to load it.
        if (!WC()->cart && function_exists("wc_load_cart")) {
            wc_load_cart();
        }
        $cart = WC()->cart;
        $items = $cart ? $cart->get_cart() : [];
        if (!$items) {
            return null;
        }
        $taxed = $cart->display_prices_including_tax();
        $lines = [];
        foreach (array_slice($items, 0, self::MAX_LINES) as $item) {
            $product = wc_get_product(absint($item["product_id"] ?? 0));
            $name = self::plain($product ? $product->get_name() : ($item["data"]->get_name() ?? ""));
            if ($name === "") {
                continue;
            }
            $lines[] = [
                "product_id" => absint($item["variation_id"] ?? 0) ?: absint($item["product_id"]),
                "name" => $name,
                "options" => self::options((array) ($item["variation"] ?? []), $product),
                "quantity" => $item["quantity"] + 0,
                "total" => self::amount((float) $item["line_subtotal"] + ($taxed ? (float) $item["line_subtotal_tax"] : 0.0)),
            ];
        }
        return $lines ? [
            "currency" => get_woocommerce_currency(),
            "subtotal" => self::amount((float) $cart->get_subtotal() + ($taxed ? (float) $cart->get_subtotal_tax() : 0.0)),
            "lines" => $lines,
        ] : null;
    }

    /** "Colore: Blu notte, Taglia: S" */
    private static function options(array $variation, $product): string
    {
        $parts = [];
        foreach ($variation as $key => $value) {
            $attribute = preg_replace("/^attribute_/", "", (string) $key);
            $term = taxonomy_exists($attribute) ? get_term_by("slug", (string) $value, $attribute) : false;
            $text = self::plain($term ? $term->name : (string) $value);
            if ($text !== "") {
                $parts[] = self::plain(wc_attribute_label($attribute, $product ?: null)) . ": " . $text;
            }
        }
        return mb_substr(implode(", ", $parts), 0, 300);
    }

    private static function plain($text): string
    {
        return mb_substr(sanitize_text_field(html_entity_decode((string) $text, ENT_QUOTES | ENT_HTML5, "UTF-8")), 0, 200);
    }

    private static function amount(float $value): string
    {
        return wc_format_decimal(max(0.0, $value), wc_get_price_decimals());
    }

    /**
     * WooCommerce put a product in a cart: counted when the chat asked for it (the widget's header). The
     * database lock keeps two adds at the same moment from writing over each other.
     */
    public static function count_addition($cart_item_key, $product_id, $quantity = 1): void
    {
        if (($_SERVER["HTTP_X_ALPHARECALL_CART"] ?? "") !== "1" || !absint($product_id)) {
            return;
        }
        global $wpdb;
        $lock = $wpdb->prefix . self::ADDS_LOCK;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery -- a lock is not data: nothing to cache.
        if ((string) $wpdb->get_var($wpdb->prepare("SELECT GET_LOCK(%s, 2)", $lock)) !== "1") {
            return;
        }
        try {
            wp_cache_delete(self::ADDS_OPTION, "options");
            $day = current_time("Y-m-d");
            $adds = self::additions();
            $adds[$day][absint($product_id)] = ($adds[$day][absint($product_id)] ?? 0) + 1;
            $oldest = self::day_before($day, self::ADDS_DAYS);
            $adds = array_filter($adds, static fn($key): bool => (string) $key >= $oldest, ARRAY_FILTER_USE_KEY);
            update_option(self::ADDS_OPTION, $adds, false);
        } finally {
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery -- releases the lock above.
            $wpdb->query($wpdb->prepare("SELECT RELEASE_LOCK(%s)", $lock));
        }
    }

    private static function additions(): array
    {
        $adds = get_option(self::ADDS_OPTION, []);
        return is_array($adds) ? $adds : [];
    }

    private static function day_before(string $day, int $days): string
    {
        return gmdate("Y-m-d", strtotime($day . " 12:00:00 UTC") - $days * DAY_IN_SECONDS);
    }

    /** Statistiche: products added from the chat in the last days (today included) and the three most added. */
    public static function stats(int $days): array
    {
        $first = self::day_before(current_time("Y-m-d"), max(1, min(self::ADDS_DAYS, $days)) - 1);
        $counts = [];
        foreach (self::additions() as $day => $products) {
            if ((string) $day < $first) {
                continue;
            }
            foreach ((array) $products as $id => $count) {
                $counts[$id] = ($counts[$id] ?? 0) + (int) $count;
            }
        }
        arsort($counts);
        $top = [];
        foreach ($counts as $id => $count) {
            $product = function_exists("wc_get_product") ? wc_get_product((int) $id) : null;
            if ($product && count($top) < 3) {
                $top[] = ["name" => self::plain($product->get_name()), "count" => $count];
            }
        }
        return ["available" => self::active(), "added" => array_sum($counts), "products" => $top];
    }
}
