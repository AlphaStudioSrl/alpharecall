<?php
/**
 * Product help for the assistant, read from WooCommerce and never written:
 *
 * - product_details: variants, stock and prices of one to three products (the
 *   assistant shows one as a variants table, two or three side by side);
 * - shipping_quote: what shipping to a postcode costs, from the store's own
 *   shipping zones and methods.
 *
 * Nothing is inferred. A product whose stock the store does not track has a
 * status and no quantity; a quantity is given only when the store's own
 * setting shows it on the product page; a shipping method this code cannot
 * work out (a carrier's live rates, a table-rate plugin) is named as such and
 * gets no amount.
 *
 * Called by the API with the tenant key (class-ar-rest.php,
 * /integrations/woocommerce/product-details and /shipping-quote).
 */

if (!defined("ABSPATH")) {
    exit;
}

require_once __DIR__ . "/class-ar-woocommerce-catalog.php";

class AlphaRecall_WooCommerce_Help
{
    public const MAX_PRODUCTS = 3;
    public const MAX_VARIATIONS = 60;
    /** Shipping methods whose cost WooCommerce itself defines and this code can work out. */
    private const COMPUTED_METHODS = ["flat_rate", "free_shipping", "local_pickup"];

    /** The store connected, and the tool not switched off in Addestramento > Strumenti. */
    private static function available(string $tool): bool
    {
        if (!class_exists("WooCommerce") || !function_exists("wc_get_product")) {
            return false;
        }
        $config = get_option("alpharecall_woocommerce", []);
        if (!is_array($config) || empty($config["enabled"])) {
            return false;
        }
        return !class_exists("AlphaRecall_WooCommerce") || AlphaRecall_WooCommerce::tool_switched_on($tool);
    }

    private static function unavailable(): WP_Error
    {
        return new WP_Error("alpharecall_woocommerce_help", "Product help is unavailable.", ["status" => 404]);
    }

    /** A product the shop shows to anyone (AlphaRecall_WooCommerce_Catalog): a variation also needs its product. */
    private static function public_product(int $product_id): ?object
    {
        return AlphaRecall_WooCommerce_Catalog::public_product($product_id);
    }

    private static function money(mixed $amount): string
    {
        return number_format((float) $amount, wc_get_price_decimals(), ".", "");
    }

    /** The price the shop page shows (with or without tax, as the store displays it), "" when none is set. */
    public static function display_price(object $product, string $raw): string
    {
        if ($raw === "") {
            return "";
        }
        return self::money(wc_get_price_to_display($product, ["price" => $raw]));
    }

    /**
     * Stock as the store records it. "tracked" is false when the store keeps
     * no count for the product: only its status is known then. The quantity is
     * given when the store's "stock display format" shows it to shoppers.
     */
    private static function stock(object $product): array
    {
        $tracked = (bool) $product->managing_stock();
        $stock = [
            "status" => sanitize_key((string) $product->get_stock_status()),
            "tracked" => $tracked,
        ];
        $quantity = $tracked ? $product->get_stock_quantity() : null;
        if ($quantity === null) {
            return $stock;
        }
        $format = (string) get_option("woocommerce_stock_format", "");
        $quantity = (int) $quantity;
        if ($format === "" || ($format === "low_amount" && $quantity <= (int) wc_get_low_stock_amount($product))) {
            $stock["quantity"] = max(0, $quantity);
        }
        return $stock;
    }

    /** The attributes shown on the product page, as label and values. */
    private static function attributes(object $product): array
    {
        $attributes = [];
        foreach ($product->get_attributes() as $attribute) {
            if (!is_object($attribute) || !method_exists($attribute, "get_name")) {
                continue;
            }
            if (!$attribute->get_visible() && !$attribute->get_variation()) {
                continue;
            }
            $name = (string) $attribute->get_name();
            $values = $attribute->is_taxonomy()
                ? wc_get_product_terms($product->get_id(), $name, ["fields" => "names"])
                : $attribute->get_options();
            $values = array_values(array_filter(array_map(
                static fn($value) => sanitize_text_field((string) $value),
                is_array($values) ? $values : []
            ), static fn($value) => $value !== ""));
            if ($values) {
                $attributes[] = [
                    "name" => sanitize_text_field((string) wc_attribute_label($name, $product)),
                    "values" => array_slice($values, 0, 40),
                    "variation" => (bool) $attribute->get_variation(),
                ];
            }
        }
        return array_slice($attributes, 0, 30);
    }

    /** One variation: its option per attribute (null: any value), price and stock. */
    private static function variation(object $parent, object $variation): array
    {
        $options = [];
        foreach ($variation->get_attributes() as $key => $value) {
            $label = sanitize_text_field((string) wc_attribute_label((string) $key, $parent));
            $value = (string) $value;
            if ($value === "") {
                $options[$label] = null;
                continue;
            }
            if (taxonomy_exists((string) $key)) {
                $term = get_term_by("slug", $value, (string) $key);
                if ($term && !is_wp_error($term)) {
                    $value = (string) $term->name;
                }
            }
            $options[$label] = sanitize_text_field($value);
        }
        $regular = (string) $variation->get_regular_price();
        $price = (string) $variation->get_price();
        return [
            "id" => $variation->get_id(),
            "options" => $options,
            "price" => self::display_price($variation, $price),
            "regular_price" => self::display_price($variation, $regular),
            "on_sale" => (bool) $variation->is_on_sale(),
            "purchasable" => (bool) $variation->is_purchasable(),
            "stock" => self::stock($variation),
        ];
    }

    private static function product(object $product): array
    {
        $categories = wp_get_post_terms($product->get_id(), "product_cat", ["fields" => "names"]);
        $categories = is_wp_error($categories) ? [] : array_values(array_map("sanitize_text_field", $categories));
        $description = trim(wp_strip_all_tags((string) $product->get_short_description()));
        $data = [
            "id" => $product->get_id(),
            "name" => substr(sanitize_text_field($product->get_name()), 0, 300),
            "type" => sanitize_key((string) $product->get_type()),
            "permalink" => esc_url_raw((string) $product->get_permalink()),
            "price" => self::display_price($product, (string) $product->get_price()),
            "regular_price" => self::display_price($product, (string) $product->get_regular_price()),
            "on_sale" => (bool) $product->is_on_sale(),
            "currency" => get_woocommerce_currency(),
            "stock" => self::stock($product),
            "attributes" => self::attributes($product),
            "categories" => array_slice($categories, 0, 10),
            "short_description" => function_exists("mb_substr") ? mb_substr($description, 0, 400) : substr($description, 0, 400),
            "sku" => sanitize_text_field((string) $product->get_sku()),
        ];
        if ($product->has_weight()) {
            $data["weight"] = wc_format_localized_decimal($product->get_weight()) . " " . get_option("woocommerce_weight_unit", "kg");
        }
        if ($product->has_dimensions()) {
            $data["dimensions"] = html_entity_decode(wp_strip_all_tags((string) wc_format_dimensions($product->get_dimensions(false))));
        }
        if ((int) $product->get_review_count() > 0) {
            $data["average_rating"] = (string) $product->get_average_rating();
            $data["review_count"] = (int) $product->get_review_count();
        }
        if ($product->is_type("variable")) {
            $variations = [];
            $children = $product->get_visible_children();
            foreach (array_slice($children, 0, self::MAX_VARIATIONS) as $child_id) {
                $variation = wc_get_product($child_id);
                if ($variation && $variation->get_status() === "publish") {
                    $variations[] = self::variation($product, $variation);
                }
            }
            $data["variations"] = $variations;
            $data["variations_truncated"] = count($children) > self::MAX_VARIATIONS;
            $prices = array_values(array_filter(array_column($variations, "price"), static fn($price) => $price !== ""));
            if ($prices) {
                $numbers = array_map("floatval", $prices);
                $data["price_min"] = self::money(min($numbers));
                $data["price_max"] = self::money(max($numbers));
            }
        }
        return $data;
    }

    /** Variants, stock and prices of up to three products. */
    public static function product_details(array $input): array|WP_Error
    {
        if (!self::available("product_details")) {
            return self::unavailable();
        }
        $ids = $input["product_ids"] ?? [];
        $ids = array_values(array_unique(array_filter(array_map("absint", is_array($ids) ? $ids : [$ids]))));
        if (!$ids) {
            return new WP_Error("alpharecall_woocommerce_help", "product_ids is required.", ["status" => 400]);
        }
        $products = [];
        $missing = [];
        foreach (array_slice($ids, 0, self::MAX_PRODUCTS) as $id) {
            $product = self::public_product($id);
            // A variation's id leads to the product it belongs to.
            if ($product && $product->is_type("variation")) {
                $product = self::public_product((int) $product->get_parent_id());
            }
            if ($product) {
                $products[$product->get_id()] = self::product($product);
            } else {
                $missing[] = $id;
            }
        }
        return [
            "products" => array_values($products),
            "not_found" => $missing,
            "prices_include_tax" => function_exists("wc_tax_enabled") && wc_tax_enabled()
                ? get_option("woocommerce_tax_display_shop", "excl") === "incl"
                : null,
        ];
    }

    /** The state code of a country from a code or a name ("MI", "Milano"), "" when unknown. */
    private static function state_code(string $country, string $state): string
    {
        $state = trim($state);
        if ($state === "") {
            return "";
        }
        $states = WC()->countries->get_states($country);
        if (!is_array($states) || !$states) {
            return "";
        }
        $upper = strtoupper($state);
        if (isset($states[$upper])) {
            return $upper;
        }
        foreach ($states as $code => $name) {
            if (strcasecmp(html_entity_decode((string) $name), $state) === 0) {
                return (string) $code;
            }
        }
        return "";
    }

    /** True when a shipping zone of the store is defined by states of this country. */
    private static function zones_use_states(string $country): bool
    {
        foreach (WC_Shipping_Zones::get_zones() as $zone) {
            foreach ((array) ($zone["zone_locations"] ?? []) as $location) {
                if (($location->type ?? "") === "state" && str_starts_with((string) ($location->code ?? ""), $country . ":")) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Cart lines for the products asked about: only what needs shipping. "missing" are the
     * ids the shop shows no product for (they come from the model, so they can be wrong).
     */
    private static function package_contents(array $items): array
    {
        $display_incl = get_option("woocommerce_tax_display_cart", "excl") === "incl";
        $contents = [];
        $listed = [];
        $missing = [];
        $subtotal = 0.0;
        $cost = 0.0;
        foreach (array_slice($items, 0, 20) as $item) {
            $product_id = is_array($item) ? absint($item["product_id"] ?? 0) : 0;
            $product = self::public_product($product_id);
            if (!$product) {
                $missing[] = $product_id;
                continue;
            }
            if (!$product->needs_shipping()) {
                continue;
            }
            $quantity = max(1, min(100, absint($item["quantity"] ?? 1)));
            // The line's cost without tax, as the cart gives it to a shipping method.
            $line = (float) wc_get_price_excluding_tax($product, ["qty" => $quantity]);
            $shown = $display_incl
                ? (float) wc_get_price_including_tax($product, ["qty" => $quantity])
                : $line;
            $key = "alpharecall_" . $product->get_id();
            $contents[$key] = [
                "key" => $key,
                "product_id" => $product->is_type("variation") ? $product->get_parent_id() : $product->get_id(),
                "variation_id" => $product->is_type("variation") ? $product->get_id() : 0,
                "variation" => [],
                "quantity" => $quantity,
                "data" => $product,
                "line_total" => $line,
                "line_subtotal" => $line,
                "line_tax" => 0,
                "line_subtotal_tax" => 0,
            ];
            $listed[] = ["product_id" => $product->get_id(), "name" => sanitize_text_field($product->get_name()), "quantity" => $quantity];
            $cost += $line;
            $subtotal += $shown;
        }
        return [$contents, $listed, $cost, $subtotal, $missing];
    }

    /** The tax on a shipping cost for a destination, as WooCommerce's own rates give it. */
    private static function shipping_tax(float $cost, object $method, array $destination, array $contents): float
    {
        if ($cost <= 0 || !wc_tax_enabled() || ($method->tax_status ?? "taxable") !== "taxable") {
            return 0.0;
        }
        $class = (string) get_option("woocommerce_shipping_tax_class", "inherit");
        if ($class === "inherit") {
            // As WooCommerce: the standard rate when any item has it, else the items' first class.
            $classes = [];
            foreach ($contents as $line) {
                $classes[] = (string) $line["data"]->get_tax_class();
            }
            $class = (!$classes || in_array("", $classes, true)) ? "" : $classes[0];
        }
        $rates = WC_Tax::find_shipping_rates([
            "country" => $destination["country"],
            "state" => $destination["state"],
            "postcode" => $destination["postcode"],
            "city" => "",
            "tax_class" => $class,
        ]);
        return (float) array_sum(WC_Tax::calc_shipping_tax($cost, $rates));
    }

    /** True when a flat rate's cost depends on what is in the cart. */
    private static function flat_rate_needs_cart(object $method): bool
    {
        if (str_contains((string) $method->get_option("cost", ""), "[")) {
            return true;
        }
        foreach ((array) ($method->instance_settings ?? []) as $key => $value) {
            if ((str_starts_with((string) $key, "class_cost_") || $key === "no_class_cost") && trim((string) $value) !== "") {
                return true;
            }
        }
        return false;
    }

    /**
     * The rates another plugin's method gives for a package. Such a method may expect the real
     * checkout (cart, session, customer): one that breaks or answers nothing gives no rate here.
     */
    private static function live_rates(object $method, array $package): array
    {
        try {
            $rates = $method->get_rates_for_package($package);
        } catch (\Throwable $error) {
            return [];
        }
        $priced = [];
        foreach (is_array($rates) ? $rates : [] as $rate) {
            if (is_object($rate) && is_numeric($rate->get_cost()) && (float) $rate->get_cost() >= 0) {
                $priced[] = $rate;
            }
        }
        return array_slice($priced, 0, 8);
    }

    /**
     * What shipping to a postcode costs, from the store's zones and methods. Flat rate, free shipping
     * and local pickup are worked out here; any other method is asked for its own rates.
     *
     * status: ok | need_state | invalid_postcode | country_not_served |
     * shipping_disabled | no_shipping_needed | no_methods | not_computable.
     */
    public static function shipping_quote(array $input): array|WP_Error
    {
        if (!self::available("shipping_quote") || !class_exists("WC_Shipping_Zones")) {
            return self::unavailable();
        }
        if (!wc_shipping_enabled()) {
            return ["status" => "shipping_disabled"];
        }
        $countries = WC()->countries;
        $country = strtoupper(sanitize_text_field((string) ($input["country"] ?? "")));
        if ($country === "") {
            $country = (string) $countries->get_base_country();
        }
        if (!array_key_exists($country, (array) $countries->get_shipping_countries())) {
            return ["status" => "country_not_served", "destination" => ["country" => $country]];
        }
        $postcode = wc_format_postcode(sanitize_text_field((string) ($input["postcode"] ?? "")), $country);
        if ($postcode === "" || !WC_Validation::is_postcode($postcode, $country)) {
            return ["status" => "invalid_postcode", "destination" => ["country" => $country]];
        }
        $state = self::state_code($country, sanitize_text_field((string) ($input["state"] ?? "")));
        $destination = ["country" => $country, "state" => $state, "postcode" => $postcode];
        if ($state === "" && self::zones_use_states($country)) {
            // The store's zones are drawn by province: the postcode alone does not pick one.
            return ["status" => "need_state", "destination" => $destination];
        }

        $items = is_array($input["items"] ?? null) ? $input["items"] : [];
        [$contents, $listed, $cost, $subtotal, $missing] = self::package_contents($items);
        if ($missing) {
            // Part of the order is unknown: the quote is the one for no products named,
            // never "nothing to ship" or the cost of the rest alone.
            [$contents, $listed, $cost, $subtotal] = self::package_contents([]);
        } elseif ($items && !$contents) {
            return ["status" => "no_shipping_needed", "destination" => $destination];
        }
        $package = [
            "contents" => $contents,
            "contents_cost" => $cost,
            "applied_coupons" => [],
            "user" => ["ID" => 0],
            "destination" => $destination + ["city" => "", "address" => "", "address_1" => "", "address_2" => ""],
            "cart_subtotal" => $subtotal,
        ];
        $zone = WC_Shipping_Zones::get_zone_matching_package($package);
        $display_incl = wc_tax_enabled() && get_option("woocommerce_tax_display_cart", "excl") === "incl";
        $options = [];
        $uncomputed = [];
        foreach ($zone->get_shipping_methods(true) as $method) {
            $label = sanitize_text_field((string) ($method->title ?: $method->method_title));
            if (!in_array($method->id, self::COMPUTED_METHODS, true)) {
                // Another plugin's method (a carrier's live rates, a table rate): the cost is the one
                // that method gives for these products, so it is asked only when they are known.
                if (!$contents) {
                    $options[] = ["kind" => "live", "label" => $label, "cost" => null, "depends_on_cart" => true];
                    continue;
                }
                $rates = self::live_rates($method, $package);
                if (!$rates) {
                    $uncomputed[] = $label;
                    continue;
                }
                foreach ($rates as $rate) {
                    $amount = (float) $rate->get_cost();
                    $tax = self::shipping_tax($amount, $method, $destination, $contents);
                    $options[] = [
                        "kind" => "live",
                        "label" => sanitize_text_field((string) $rate->get_label()),
                        "cost" => self::money($display_incl ? $amount + $tax : $amount),
                        "available" => true,
                    ];
                }
                continue;
            }
            if ($method->id === "free_shipping") {
                $requires = (string) ($method->requires ?? "");
                $minimum = (float) ($method->min_amount ?? 0);
                $option = ["kind" => "free_shipping", "label" => $label, "cost" => self::money(0)];
                if (in_array($requires, ["min_amount", "either", "both"], true)) {
                    $option["min_amount"] = self::money($minimum);
                }
                if (in_array($requires, ["coupon", "either", "both"], true)) {
                    $option["needs_coupon"] = $requires === "either" ? "or_min_amount" : ($requires === "both" ? "and_min_amount" : "yes");
                }
                // Reached or not is said only when the cart is known and no coupon is in play.
                if ($requires === "") {
                    $option["available"] = true;
                } elseif ($requires === "min_amount" && $contents) {
                    $option["available"] = round($subtotal, wc_get_price_decimals()) >= $minimum;
                } elseif ($requires === "either" && $contents && round($subtotal, wc_get_price_decimals()) >= $minimum) {
                    $option["available"] = true;
                }
                $options[] = $option;
                continue;
            }
            if ($method->id === "flat_rate" && !$contents && self::flat_rate_needs_cart($method)) {
                $options[] = ["kind" => "flat_rate", "label" => $label, "cost" => null, "depends_on_cart" => true];
                continue;
            }
            foreach ($method->get_rates_for_package($package) as $rate) {
                $amount = (float) $rate->get_cost();
                $tax = self::shipping_tax($amount, $method, $destination, $contents);
                $options[] = [
                    "kind" => $method->id,
                    "label" => sanitize_text_field((string) $rate->get_label()),
                    "cost" => self::money($display_incl ? $amount + $tax : $amount),
                    "available" => true,
                ];
            }
        }
        $result = [
            "status" => $options ? "ok" : ($uncomputed ? "not_computable" : "no_methods"),
            "destination" => $destination,
            "zone" => sanitize_text_field((string) $zone->get_zone_name()),
            "currency" => get_woocommerce_currency(),
            "options" => $options,
            "uncomputed" => $uncomputed,
            "items" => $listed,
            "prices_include_tax" => wc_tax_enabled() ? $display_incl : null,
        ];
        if ($missing) {
            $result["not_found"] = $missing;
        }
        if ($contents) {
            $result["subtotal"] = self::money($subtotal);
        }
        return $result;
    }
}
