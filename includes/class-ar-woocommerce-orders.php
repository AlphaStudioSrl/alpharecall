<?php
if (!defined("ABSPATH")) {
    exit;
}

/**
 * Orders as the assistant and the staff read them. Read-only: nothing here
 * writes to the store.
 *
 * Shipment tracking has one source, the free plugin Advanced Shipment Tracking
 * for WooCommerce, through its own function. Other plugins write the same
 * order meta; it is not read, and nothing is inferred from the order's state.
 */
final class AlphaRecall_WooCommerce_Orders
{
    public const RECENT_LIMIT = 5;
    private const NOT_FOUND = "Order not found or customer verification failed.";
    /**
     * States of an order its buyer never sees in the store's own account page:
     * in the bin, a draft, a block checkout that was never placed. The shopper
     * paths treat them as no order at all.
     */
    private const HIDDEN_FROM_SHOPPER = ["trash", "draft", "auto-draft", "checkout-draft"];

    /** Whether Advanced Shipment Tracking is active on this store. */
    public static function tracking_available(): bool
    {
        return function_exists("ast_get_tracking_items");
    }

    /**
     * The shipments the store saved for this order: carrier, number, the
     * carrier's tracking page and the shipping date. Empty without the plugin.
     *
     * @return list<array{provider: string, number: string, url: ?string, shipped_at: ?string}>
     */
    public static function tracking(WC_Order $order): array
    {
        if (!self::tracking_available()) {
            return [];
        }
        $items = ast_get_tracking_items($order->get_id());
        $shipments = [];
        foreach (is_array($items) ? $items : [] as $item) {
            if (!is_array($item)) {
                continue;
            }
            $number = sanitize_text_field((string) ($item["tracking_number"] ?? ""));
            if ($number === "") {
                continue;
            }
            $provider = "";
            foreach (["formatted_tracking_provider", "custom_tracking_provider", "tracking_provider"] as $key) {
                $provider = sanitize_text_field((string) ($item[$key] ?? ""));
                if ($provider !== "") {
                    break;
                }
            }
            $url = "";
            foreach (["ast_tracking_link", "formatted_tracking_link"] as $key) {
                $candidate = (string) ($item[$key] ?? "");
                if (preg_match('#^https?://#i', $candidate) === 1) {
                    $url = esc_url_raw($candidate);
                    break;
                }
            }
            $shipped = $item["date_shipped"] ?? "";
            $shipments[] = [
                "provider" => $provider,
                "number" => $number,
                "url" => $url !== "" ? $url : null,
                "shipped_at" => is_numeric($shipped) && (int) $shipped > 0 ? gmdate("Y-m-d", (int) $shipped) : null,
            ];
        }
        return $shipments;
    }

    /**
     * The order as its buyer may see it: state, items, totals, shipments. No address, no e-mail.
     *
     * Amounts follow the store's own setting for carts and orders, like its receipts: with
     * tax (then there is no tax row, only how much of the total is tax) or without.
     */
    public static function view(WC_Order $order): array
    {
        $with_tax = get_option("woocommerce_tax_display_cart", "excl") === "incl";
        $items = [];
        $subtotal_tax = 0.0;
        foreach ($order->get_items("line_item") as $item_id => $item) {
            $product = $item->get_product();
            $image_url = "";
            if ($product && $product->get_image_id()) {
                $image_url = (string) wp_get_attachment_image_url($product->get_image_id(), "thumbnail");
            }
            $item_data = [
                "id" => (string) $item_id,
                "name" => sanitize_text_field((string) $item->get_name()),
                "quantity" => max(1, (int) $item->get_quantity()),
                "unitPrice" => (float) $order->get_item_subtotal($item, $with_tax, false),
            ];
            $subtotal_tax += $with_tax ? (float) $item->get_subtotal_tax() : 0.0;
            if ($image_url) {
                $item_data["imageUrl"] = $image_url;
            }
            $items[] = $item_data;
        }
        $fees = [];
        foreach ($order->get_fees() as $fee) {
            $fees[] = [
                "name" => sanitize_text_field((string) $fee->get_name()) ?: __("Fee", "alpharecall"),
                "amount" => (float) $fee->get_total() + ($with_tax ? (float) $fee->get_total_tax() : 0.0),
            ];
        }
        $created = $order->get_date_created();
        $completed = $order->get_date_completed();
        $status_label = wc_get_order_status_name($order->get_status());
        return [
            "verified" => true,
            "order_id" => $order->get_id(),
            "order_number" => (string) $order->get_order_number(),
            "status" => (string) $order->get_status(),
            "status_label" => $status_label,
            "title" => "Order #" . $order->get_order_number() . " - " . $status_label,
            "created_at" => $created ? $created->date("c") : null,
            "completed_at" => $completed ? $completed->date("c") : null,
            "items" => $items,
            "pricing" => [
                "subtotal" => (float) $order->get_subtotal() + $subtotal_tax,
                "discount" => (float) $order->get_discount_total() + ($with_tax ? (float) $order->get_discount_tax() : 0.0),
                "shipping" => (float) $order->get_shipping_total() + ($with_tax ? (float) $order->get_shipping_tax() : 0.0),
                "fees" => $fees,
                ($with_tax ? "tax_included" : "tax") => (float) $order->get_total_tax(),
                "total" => (float) $order->get_total(),
                "currency" => (string) $order->get_currency(),
            ],
            "shipping_method" => sanitize_text_field((string) $order->get_shipping_method()),
            "tracking" => self::tracking($order),
            "tracking_available" => self::tracking_available(),
        ];
    }

    /** One row of an order list. */
    public static function summary(WC_Order $order): array
    {
        $created = $order->get_date_created();
        return [
            "order_id" => $order->get_id(),
            "order_number" => (string) $order->get_order_number(),
            "status" => (string) $order->get_status(),
            "status_label" => wc_get_order_status_name($order->get_status()),
            "created_at" => $created ? $created->date("c") : null,
            "total" => (float) $order->get_total(),
            "currency" => (string) $order->get_currency(),
            "item_count" => (int) $order->get_item_count(),
            "has_tracking" => self::tracking($order) !== [],
        ];
    }

    /**
     * The order behind the number the customer sees ("#1042"). A store with a
     * sequential order-number plugin shows 1042 for order id 58231; those
     * plugins map it through WooCommerce's own order-tracking filter, as the
     * [woocommerce_order_tracking] form does. Without one it is the id.
     * A refund id gives a WC_Order_Refund, which is not an order.
     */
    public static function find(mixed $number): ?WC_Order
    {
        $order_number = ltrim(sanitize_text_field(is_scalar($number) ? (string) $number : ""), "#");
        $order_id = absint(apply_filters("woocommerce_shortcode_order_tracking_order_id", $order_number)); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- WooCommerce's hook, applied as WooCommerce does.
        if (!$order_id) {
            return null;
        }
        $order = wc_get_order($order_id);
        return $order instanceof WC_Order ? $order : null;
    }

    /** The store's order states but the hidden ones, as wc_get_orders() takes them ("wc-processing"). */
    private static function shopper_statuses(): array
    {
        if (!function_exists("wc_get_order_statuses")) {
            return [];
        }
        $hidden = array_map(static fn(string $status): string => "wc-" . $status, self::HIDDEN_FROM_SHOPPER);
        return array_values(array_filter(
            array_map("strval", array_keys((array) wc_get_order_statuses())),
            static fn(string $status): bool => !in_array($status, $hidden, true) && !in_array($status, self::HIDDEN_FROM_SHOPPER, true)
        ));
    }

    /** Whether the buyer may be shown this order (see HIDDEN_FROM_SHOPPER). */
    private static function shopper_visible(WC_Order $order): bool
    {
        return !in_array((string) $order->get_status(), self::HIDDEN_FROM_SHOPPER, true);
    }

    /**
     * Guest: the order number and the billing e-mail. A miss never says which of the two was wrong.
     *
     * The address is compared as it was typed (case and outer spaces aside), never
     * after sanitize_email(): that function deletes the characters it does not
     * allow, so "buyer@example.<other letters>.com" would become the buyer's
     * address here while the code goes to the address as typed. An address
     * sanitize_email() would change is therefore no match.
     */
    public static function by_email(array $input): array|WP_Error
    {
        $typed = $input["email"] ?? "";
        $email = is_string($typed) ? strtolower(trim($typed)) : "";
        if ($email === "" || sanitize_email($email) !== $email || !is_email($email)) {
            return self::not_found();
        }
        $order = self::find($input["order_id"] ?? null);
        $billing_email = $order ? strtolower((string) $order->get_billing_email()) : "";
        if (!$order || $billing_email === "" || !hash_equals($billing_email, $email) || !self::shopper_visible($order)) {
            return self::not_found();
        }
        return self::view($order);
    }

    /**
     * A signed-in shopper (the WordPress account of the chat request): one of
     * their orders in full, or their most recent ones as a list.
     */
    public static function for_customer(array $input): array|WP_Error
    {
        $customer_id = absint($input["customer_id"] ?? 0);
        if ($customer_id < 1) {
            return self::not_found();
        }
        $number = $input["order_id"] ?? null;
        if ($number !== null && $number !== "") {
            $order = self::find($number);
            if (!$order || (int) $order->get_customer_id() !== $customer_id || !self::shopper_visible($order)) {
                return self::not_found();
            }
            return self::view($order);
        }
        $query = ["customer_id" => $customer_id];
        $statuses = self::shopper_statuses();
        if ($statuses !== []) {
            // Asked of the store, so hidden orders do not use up the five rows.
            $query["status"] = $statuses;
        }
        $orders = array_values(array_filter(
            self::recent($query),
            static fn(WC_Order $order): bool => self::shopper_visible($order)
        ));
        return [
            "verified" => true,
            "orders" => array_map([self::class, "summary"], $orders),
        ];
    }

    /**
     * Whether the signed-in user may read the store's orders: the capability
     * WooCommerce's own REST API asks for a read of shop orders
     * (wc_rest_check_post_permissions: the order type's read_private_posts).
     * The Team di supporto role is this plugin's and does not carry it.
     */
    public static function staff_may_read(): bool
    {
        return current_user_can("read_private_shop_orders");
    }

    /**
     * The panel for a user who may not read orders: that an order is attached,
     * its number and the kind of request (the conversation shows both), and
     * nothing read from the store.
     */
    private static function staff_panel_restricted(array $links): array
    {
        $orders = [];
        foreach ($links as $link) {
            if (!is_array($link)) {
                continue;
            }
            $orders[] = [
                "order_number" => (string) ($link["order_number"] ?? ""),
                "request_kind" => isset($link["request_kind"]) ? (string) $link["request_kind"] : null,
                "attached_at" => isset($link["created_at"]) ? (string) $link["created_at"] : null,
                "found" => false,
                "restricted" => true,
            ];
        }
        return [
            "store" => [
                "available" => class_exists("WooCommerce") && function_exists("wc_get_order"),
                "tracking" => self::tracking_available(),
                "restricted" => true,
            ],
            "orders" => $orders,
            "recent" => [],
        ];
    }

    /**
     * The order panel beside a conversation in Messaggi: each order attached to
     * it (rows the API keeps, `$links`), read from the store now, and the same
     * customer's other recent orders.
     */
    public static function staff_panel(array $links): array
    {
        if (!self::staff_may_read()) {
            return self::staff_panel_restricted($links);
        }
        $orders = [];
        $attached = [];
        $customer = null;
        foreach ($links as $link) {
            if (!is_array($link)) {
                continue;
            }
            $row = [
                "order_id" => (string) ($link["order_id"] ?? ""),
                "order_number" => (string) ($link["order_number"] ?? ""),
                "verified_via" => (string) ($link["verified_via"] ?? ""),
                "request_kind" => isset($link["request_kind"]) ? (string) $link["request_kind"] : null,
                "request_note" => isset($link["request_note"]) ? (string) $link["request_note"] : null,
                "case_id" => isset($link["case_id"]) ? (int) $link["case_id"] : null,
                // Not "created_at": that is the order's own date, from view() below.
                "attached_at" => isset($link["created_at"]) ? (string) $link["created_at"] : null,
            ];
            $order = function_exists("wc_get_order") ? wc_get_order(absint($row["order_id"])) : null;
            if (!($order instanceof WC_Order)) {
                $orders[] = $row + ["found" => false];
                continue;
            }
            $attached[] = $order->get_id();
            $customer = $customer ?? $order;
            $destination = trim(sprintf(
                "%s %s",
                (string) ($order->get_shipping_postcode() ?: $order->get_billing_postcode()),
                (string) ($order->get_shipping_city() ?: $order->get_billing_city())
            ));
            $country = (string) ($order->get_shipping_country() ?: $order->get_billing_country());
            $orders[] = $row + ["found" => true] + self::view($order) + [
                "customer" => [
                    "name" => sanitize_text_field((string) $order->get_formatted_billing_full_name()),
                    "email" => (string) $order->get_billing_email(),
                    "registered" => (int) $order->get_customer_id() > 0,
                ],
                "shipping" => [
                    "destination" => implode(", ", array_filter([$destination, $country])),
                    "method" => sanitize_text_field((string) $order->get_shipping_method()),
                ],
                "payment_method" => sanitize_text_field((string) $order->get_payment_method_title()),
                "edit_url" => current_user_can("edit_shop_orders") ? (string) $order->get_edit_order_url() : null,
            ];
        }
        $recent = [];
        if ($customer) {
            $query = (int) $customer->get_customer_id() > 0
                ? ["customer_id" => (int) $customer->get_customer_id()]
                : ["billing_email" => strtolower((string) $customer->get_billing_email())];
            // A few more than shown: the attached ones are left out below.
            foreach (self::recent($query, self::RECENT_LIMIT + count($attached)) as $order) {
                if (!in_array($order->get_id(), $attached, true) && count($recent) < self::RECENT_LIMIT) {
                    $recent[] = self::summary($order);
                }
            }
        }
        return [
            "store" => [
                "available" => class_exists("WooCommerce") && function_exists("wc_get_order"),
                "tracking" => self::tracking_available(),
            ],
            "orders" => $orders,
            "recent" => $recent,
        ];
    }

    /** @return list<WC_Order> */
    private static function recent(array $query, int $limit = self::RECENT_LIMIT): array
    {
        if (!function_exists("wc_get_orders")) {
            return [];
        }
        $found = wc_get_orders($query + ["limit" => $limit, "orderby" => "date", "order" => "DESC", "type" => "shop_order"]);
        return array_values(array_filter(is_array($found) ? $found : [], static fn($order): bool => $order instanceof WC_Order));
    }

    private static function not_found(): WP_Error
    {
        return new WP_Error("alpharecall_woocommerce_order", self::NOT_FOUND, ["status" => 404]);
    }
}
