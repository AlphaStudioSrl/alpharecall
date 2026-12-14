<?php

if (!defined("ABSPATH")) {
    exit;
}

/**
 * Which products the assistant may name to a visitor: the ones the shop itself shows
 * to anyone. Shared by the product help (product_details, shipping_quote) and the
 * cart link, whose ids come from the model and so from whatever the visitor typed.
 *
 * A variation is its own post, published and without a password of its own even when
 * the product it belongs to is a draft, private, hidden or password protected: it is
 * public only when that product is.
 */
final class AlphaRecall_WooCommerce_Catalog
{
    /** The product (or variation) when the shop shows it to anyone, else null. */
    public static function public_product(int $product_id): ?object
    {
        $product = $product_id > 0 && function_exists("wc_get_product") ? wc_get_product($product_id) : null;
        if (!$product || !self::shown($product)) {
            return null;
        }
        if ($product->is_type("variation")) {
            $parent_id = (int) $product->get_parent_id();
            $parent = $parent_id > 0 ? wc_get_product($parent_id) : null;
            if (!$parent || $parent->is_type("variation") || !self::shown($parent)) {
                return null;
            }
        }
        return $product;
    }

    /** Published, not hidden from the catalogue, not behind a password. */
    private static function shown(object $product): bool
    {
        return $product->get_status() === "publish"
            && $product->get_catalog_visibility() !== "hidden"
            && (string) get_post_field("post_password", $product->get_id()) === "";
    }
}
