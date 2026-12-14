<?php

if (!defined("ABSPATH")) {
    exit;
}

/**
 * Keeps the assistant's copy of the site's pages and posts current.
 *
 * The index only changed when someone pressed "Sincronizza": an owner who
 * fixed the address on the contact page kept getting the old (theme demo)
 * address in the chat until the next manual sync, which never came. Now any
 * edit to a published page or post, a publish, an unpublish or a trash queues
 * one incremental sync a few minutes later. Edits made in the meantime fold
 * into that same run (one scheduled event at a time), unchanged pages are
 * skipped by their content hash on the API side, and pages gone from the site
 * are dropped from the index there.
 */
class AlphaRecall_Content_Sync
{
    public const SYNC_HOOK = "alpharecall_content_changed_sync";
    /** Long enough for a burst of edits (or a page builder's several saves) to become one run. */
    public const DELAY_SECONDS = 5 * MINUTE_IN_SECONDS;
    public const RETRY_SECONDS = 30 * MINUTE_IN_SECONDS;
    private const POST_TYPES = ["page", "post"];
    /** What the owner last chose to sync (Contenuti, onboarding): pages, posts or both. */
    public const SCOPE_OPTION = "alpharecall_sync_scope";

    private static ?AlphaRecall_Content_Sync $instance = null;

    public static function get_instance(): AlphaRecall_Content_Sync
    {
        if (!self::$instance) {
            self::$instance = new AlphaRecall_Content_Sync();
        }
        return self::$instance;
    }

    private function __construct()
    {
        add_action("transition_post_status", [$this, "post_status_changed"], 20, 3);
        // A permanent delete of a published page skips the trash, and with it
        // transition_post_status.
        add_action("before_delete_post", [$this, "post_deleted"], 20, 2);
        add_action(self::SYNC_HOOK, [$this, "run_sync"]);
        add_action("rest_api_init", [self::class, "register_types_field"]);
    }

    /** The field the sync reads on /wp/v2/types (app/ingestion.py PUBLIC_TYPE_FIELD). */
    public const PUBLIC_TYPE_FIELD = "alpharecall_public";

    /**
     * Marks each post type listed by /wp/v2/types as public or not. The listing
     * also names types registered for the REST API only (lead or booking records,
     * internal notes of a plugin): their items are readable over REST but are on no
     * page of the site, and the sync must not hand them to the chat.
     */
    public static function register_types_field(): void
    {
        register_rest_field("type", self::PUBLIC_TYPE_FIELD, [
            "get_callback" => static function ($item) {
                return self::post_type_is_public((string) ($item["slug"] ?? ""));
            },
            "schema" => [
                "description" => "Whether the post type has public pages on the site.",
                "type" => "boolean",
                "context" => ["view", "edit", "embed"],
                "readonly" => true,
            ],
        ]);
    }

    /** Public and with its own pages on the site (is_post_type_viewable: publicly queryable). */
    public static function post_type_is_public(string $slug): bool
    {
        $type = $slug !== "" ? get_post_type_object($slug) : null;
        return $type !== null && !empty($type->public) && is_post_type_viewable($type);
    }

    public static function deactivate(): void
    {
        wp_clear_scheduled_hook(self::SYNC_HOOK);
    }

    /**
     * Fires on every save, including a published page saved again unchanged
     * in status: that is the edit case. Drafts, autosaves and revisions never
     * reach visitors, so they are not a reason to sync.
     */
    public function post_status_changed($new_status, $old_status, $post): void
    {
        if (!self::should_sync($new_status, $old_status, $post)) {
            return;
        }
        self::schedule(self::DELAY_SECONDS);
    }

    public function post_deleted($post_id, $post = null): void
    {
        if ($post instanceof WP_Post && self::should_sync("trash", (string) ($post->post_status ?? ""), $post)) {
            self::schedule(self::DELAY_SECONDS);
        }
    }

    /**
     * Something stored outside the post changed what the index holds of it (its
     * language or translations, class-ar-languages.php): queue the same sync an
     * edit queues. True when one was queued.
     */
    public static function indexed_post_changed($post): bool
    {
        if (!($post instanceof WP_Post) || !self::should_sync($post->post_status, $post->post_status, $post)) {
            return false;
        }
        self::schedule(self::DELAY_SECONDS);
        return true;
    }

    /** Remember the owner's choice of pages and posts, so an automatic sync reads the same. */
    public static function remember_scope(array $payload): void
    {
        update_option(self::SCOPE_OPTION, [
            "include_posts" => !empty($payload["include_posts"]),
            "include_pages" => !empty($payload["include_pages"]),
        ], false);
    }

    /** Pages and posts unless the owner chose otherwise; a site that never synced reads both. */
    public static function scope(): array
    {
        $saved = get_option(self::SCOPE_OPTION, []);
        $saved = is_array($saved) ? $saved : [];
        return [
            "include_posts" => (bool) ($saved["include_posts"] ?? true),
            "include_pages" => (bool) ($saved["include_pages"] ?? true),
        ];
    }

    public static function should_sync($new_status, $old_status, $post): bool
    {
        if (!($post instanceof WP_Post) || !in_array($post->post_type, self::POST_TYPES, true)) {
            return false;
        }
        // A post on a site that syncs only pages (or the reverse) changes nothing indexed.
        $scope = self::scope();
        if (!$scope[$post->post_type === "post" ? "include_posts" : "include_pages"]) {
            return false;
        }
        if (wp_is_post_revision($post) || wp_is_post_autosave($post)) {
            return false;
        }
        // Visible before or after: an edit, a publish, an unpublish, a trash.
        if ($new_status !== "publish" && $old_status !== "publish") {
            return false;
        }
        $options = AlphaRecall_Settings::get_options();
        return (int) ($options["tenant_id"] ?? 0) > 0;
    }

    /**
     * What the knowledge sync leaves out: the pages the owner excluded, and
     * WooCommerce's cart, checkout, account and shop pages. Those hold a store
     * widget, not text, and as sources they were named under answers ("Cart",
     * "My account"). The products themselves come from the catalog sync.
     *
     * Each page is sent by its WordPress id (the API drops a REST item with that
     * id, whatever its address) and, when published, by its address too (the
     * sitemap path matches addresses only). The id holds when the page is
     * republished under another slug or was not published at the last sync, and
     * a page's Polylang translations are left out with it. The API matches each
     * address exactly (or a bare id). A store page that is also the front page
     * (or a translation of it) is still never sent: excluding it would drop the
     * site's home page from the knowledge.
     */
    public static function exclude_patterns(array $options): array
    {
        $patterns = [];
        foreach (self::excluded_ids($options) as $page_id) {
            $patterns[] = (string) $page_id;
            if (get_post_status($page_id) !== "publish") {
                continue;
            }
            $url = get_permalink($page_id);
            if ($url && !in_array($url, $patterns, true)) {
                $patterns[] = $url;
            }
        }
        return $patterns;
    }

    /** The published pages the sync leaves out (see exclude_patterns), by id: what the counts subtract. */
    public static function excluded_page_ids(array $options): array
    {
        return array_values(array_filter(
            self::excluded_ids($options),
            static fn (int $page_id): bool => get_post_status($page_id) === "publish"
        ));
    }

    /**
     * Every id the sync leaves out, published or not: the owner's exclusions, the
     * store pages, and the translations of each (Polylang), never the front page
     * or a translation of it.
     */
    private static function excluded_ids(array $options): array
    {
        $page_ids = array_map("intval", (array) ($options["exclude_page_ids"] ?? []));
        if (function_exists("wc_get_page_id")) {
            foreach (["cart", "checkout", "myaccount", "shop"] as $store_page) {
                $page_ids[] = (int) wc_get_page_id($store_page);
            }
        }
        $front = array_map("intval", array_merge(
            [(int) get_option("page_on_front", 0)],
            self::translations((int) get_option("page_on_front", 0))
        ));
        $home = untrailingslashit(home_url("/"));
        $ids = [];
        foreach ($page_ids as $page_id) {
            if ($page_id <= 0) {
                continue;
            }
            foreach (array_merge([$page_id], self::translations($page_id)) as $id) {
                if ($id <= 0 || in_array($id, $ids, true) || in_array($id, $front, true)) {
                    continue;
                }
                if (get_post_status($id) === false) {
                    continue; // deleted for good: nothing left to index
                }
                $url = get_permalink($id);
                if ($url && untrailingslashit($url) === $home) {
                    continue;
                }
                $ids[] = $id;
            }
        }
        return $ids;
    }

    /** The other language versions of a page (Polylang), by id; none without Polylang. */
    private static function translations(int $page_id): array
    {
        if ($page_id <= 0 || !function_exists("pll_get_post_translations")) {
            return [];
        }
        $ids = [];
        foreach ((array) pll_get_post_translations($page_id) as $other_id) {
            $other_id = (int) $other_id;
            if ($other_id > 0 && $other_id !== $page_id) {
                $ids[] = $other_id;
            }
        }
        return $ids;
    }

    private static function schedule(int $delay): void
    {
        if (wp_next_scheduled(self::SYNC_HOOK)) {
            return;
        }
        wp_schedule_single_event(time() + $delay, self::SYNC_HOOK);
    }

    public function run_sync(): void
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return;
        }
        $exclude_patterns = self::exclude_patterns($options);
        $scope = self::scope();
        if (!$scope["include_posts"] && !$scope["include_pages"]) {
            return;
        }
        // The same request the Contenuti page sends: incremental, through the
        // WordPress REST API, the pages and posts the owner chose to sync.
        $result = AlphaRecall_Client::get_instance()->start_ingestion($tenant_id, [
            "include_posts" => $scope["include_posts"],
            "include_pages" => $scope["include_pages"],
            "exclude_patterns" => $exclude_patterns,
            "mode" => "wp_api",
            "replace_all" => false,
            "site_url" => home_url(),
        ]);
        if (is_wp_error($result)) {
            // The API was unreachable or busy: the edit must still land, later.
            // A refusal of the request itself (the site's address is not the
            // tenant's, the tenant is gone) is the same every time: no retry,
            // or the site would ask again every half hour for good.
            $data = $result->get_error_data();
            $status = is_array($data) ? (int) ($data["status"] ?? 0) : 0;
            if ($status < 400 || $status >= 500 || in_array($status, [401, 403, 408, 429], true)) {
                self::schedule(self::RETRY_SECONDS);
            }
        }
    }
}
