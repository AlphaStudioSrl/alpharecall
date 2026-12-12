<?php

if (!defined("ABSPATH")) {
    exit;
}

/**
 * Sites in more than one language (Polylang, the free plugin).
 *
 * The assistant answers a visitor from the pages in their language and falls
 * back to the site's main language only where those say nothing. For that the
 * API needs three things from the site, all read here from Polylang's own
 * functions and nowhere else:
 *
 * - each page's language and its translations, added to the WordPress REST
 *   item the content sync reads (field "alpharecall_language");
 * - the language of the page the visitor is chatting from: the chat's stream
 *   address is printed with that page's language, and the request that carries
 *   a message names it to the API in a header, after checking it is one of the
 *   site's languages;
 * - a sync when a page's language or translations change.
 *
 * Without Polylang, or with one language, nothing here does anything: no REST
 * field, no header, the same stream address.
 */
class AlphaRecall_Languages
{
    public const REST_FIELD = "alpharecall_language";
    public const PAGE_HEADER = "X-AlphaRecall-Page-Language";

    private static ?AlphaRecall_Languages $instance = null;

    public static function get_instance(): AlphaRecall_Languages
    {
        if (!self::$instance) {
            self::$instance = new AlphaRecall_Languages();
        }
        return self::$instance;
    }

    private function __construct()
    {
        add_action("rest_api_init", [self::class, "register_rest_field"]);
        // Polylang saves a page's language and translations after the page itself:
        // a translation linked from another page's editor never touches this one.
        add_action("pll_save_post", [self::class, "translations_saved"], 20, 3);
    }

    /** The site's languages, main one first; empty unless Polylang runs with at least two. */
    public static function languages(): array
    {
        if (!function_exists("pll_languages_list") || !function_exists("pll_default_language")
            || !function_exists("pll_get_post_language") || !function_exists("pll_get_post_translations")) {
            return [];
        }
        $list = array_values(array_filter(array_map("strval", (array) pll_languages_list()), [self::class, "is_code"]));
        if (count($list) < 2) {
            return [];
        }
        $default = (string) pll_default_language();
        if (in_array($default, $list, true)) {
            $list = array_values(array_unique(array_merge([$default], $list)));
        }
        return $list;
    }

    public static function active(): bool
    {
        return self::languages() !== [];
    }

    public static function is_code($value): bool
    {
        return is_string($value) && preg_match('/^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})?$/', $value) === 1;
    }

    public static function register_rest_field(): void
    {
        if (!self::active()) {
            return;
        }
        $types = array_values(get_post_types(["public" => true, "show_in_rest" => true]));
        register_rest_field($types, self::REST_FIELD, [
            "get_callback" => static function ($item) {
                return self::post_language((int) ($item["id"] ?? 0));
            },
            "schema" => null,
        ]);
    }

    /**
     * A page's language, the site's languages and its published translations
     * (language => id, address, title); null for a page Polylang gave no language.
     */
    public static function post_language(int $post_id): ?array
    {
        $languages = self::languages();
        if (!$languages || $post_id <= 0) {
            return null;
        }
        $lang = (string) pll_get_post_language($post_id);
        if (!in_array($lang, $languages, true)) {
            return null;
        }
        $translations = [];
        foreach ((array) pll_get_post_translations($post_id) as $code => $other_id) {
            $other_id = (int) $other_id;
            if ($code === $lang || $other_id <= 0 || $other_id === $post_id || !in_array($code, $languages, true)) {
                continue;
            }
            // Only what a visitor can open: a draft translation is not a page of the site yet.
            if (get_post_status($other_id) !== "publish") {
                continue;
            }
            $url = get_permalink($other_id);
            if (!$url) {
                continue;
            }
            $translations[$code] = [
                "id" => $other_id,
                "url" => $url,
                "title" => html_entity_decode(wp_strip_all_tags((string) get_the_title($other_id)), ENT_QUOTES, "UTF-8"),
            ];
        }
        ksort($translations);
        return [
            "lang" => $lang,
            "default" => $languages[0],
            "languages" => $languages,
            "translations" => $translations,
        ];
    }

    /** The language of the page being rendered, or of the chat request made from it; "" when unknown. */
    public static function current(): string
    {
        $languages = self::languages();
        if (!$languages) {
            return "";
        }
        $lang = function_exists("pll_current_language") ? (string) pll_current_language() : "";
        if (!in_array($lang, $languages, true)) {
            // The stream address carries the page's language (stream_url): read it
            // ourselves where Polylang did not (a REST request has no language).
            // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- a language code, checked against the site's list.
            $lang = isset($_GET["lang"]) ? sanitize_key(wp_unslash((string) $_GET["lang"])) : "";
        }
        return in_array($lang, $languages, true) ? $lang : "";
    }

    /** The chat's stream address for this page: with the page's language on a multilingual site. */
    public static function stream_url(string $url): string
    {
        $lang = self::current();
        return $lang === "" ? $url : add_query_arg("lang", $lang, $url);
    }

    /**
     * The visitor's page language for the API, sent with each chat turn.
     *
     * @return array<string, string>
     */
    public static function page_headers(): array
    {
        $lang = self::current();
        return $lang === "" ? [] : [self::PAGE_HEADER => $lang];
    }

    public static function translations_saved($post_id, $post = null, $translations = null): void
    {
        if (!self::active() || !class_exists("AlphaRecall_Content_Sync")) {
            return;
        }
        // Every page of the group now names a different set of translations.
        $ids = array_unique(array_filter(array_map("intval", array_merge([(int) $post_id], (array) $translations))));
        foreach ($ids as $id) {
            if (AlphaRecall_Content_Sync::indexed_post_changed(get_post($id))) {
                return;
            }
        }
    }
}
