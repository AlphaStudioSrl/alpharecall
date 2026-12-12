<?php

if (!defined("ABSPATH")) {
    exit;
}

/**
 * Addestramento > Qualità (0.6.0): the proxy to the tenant's /quality endpoints.
 *
 * Index health, the sources to check and the test questions (a question and the
 * page that should answer it, run again after every content sync). Everything is
 * the API's; this class adds one thing only WordPress knows: the published pages
 * and posts changed since the last sync (changed_since).
 *
 * Administrators only (require_admin, like the rest of Addestramento). The acting
 * user and the tenant come from the WordPress session (AlphaRecall_Client), never
 * from the browser; a body is rebuilt field by field before it goes up.
 */
class AlphaRecall_Rest_Quality
{
    private const MAX_QUESTIONS = 50;
    private const MAX_QUESTION_CHARS = 300;
    private const ORIGINS = ["visitor", "site", "manual"];
    /** Changed pages named in the answer; the count stops at CHANGED_SCAN. */
    private const CHANGED_SHOWN = 5;
    private const CHANGED_SCAN = 50;

    /** Method, route pattern and handler: read by the REST registration and by the admin-ajax fallback. */
    private const ROUTES = [
        ["GET", "/quality", "overview"],
        ["GET", "/quality/summary", "summary"],
        ["GET", "/quality/pages", "pages"],
        ["GET", "/quality/tests/suggestions", "suggestions"],
        ["POST", "/quality/tests", "keep"],
        ["POST", "/quality/tests/dismiss", "dismiss"],
        ["POST", "/quality/tests/run", "run"],
        ["PUT", "/quality/tests/(?P<id>\\d+)", "set_expected"],
        ["DELETE", "/quality/tests/(?P<id>\\d+)", "remove"],
        ["POST", "/quality/stale/reviewed", "reviewed"],
    ];

    /** Called from AlphaRecall_Rest::register_routes(). */
    public static function register(AlphaRecall_Rest $rest): void
    {
        foreach (self::ROUTES as [$method, $path, $handler]) {
            register_rest_route("alpharecall/v1", $path, [
                "methods" => $method,
                "permission_callback" => [$rest, "require_admin"],
                "callback" => [self::class, $handler],
            ]);
        }
    }

    /**
     * The same routes for the admin-ajax fallback (AlphaRecall_Rest::ajax_route, hosts
     * that block /wp-json): [callback, permission callback], or null when the route is
     * not one of these. The id in the path is set on the request.
     */
    public static function ajax_route(AlphaRecall_Rest $rest, string $method, string $route, WP_REST_Request $request): ?array
    {
        foreach (self::ROUTES as [$route_method, $pattern, $handler]) {
            if ($route_method !== $method || preg_match("#^" . $pattern . "$#", $route, $matches) !== 1) {
                continue;
            }
            foreach ($matches as $key => $value) {
                if (is_string($key)) {
                    $request->set_param($key, (int) $value);
                }
            }
            return [[self::class, $handler], [$rest, "require_admin"]];
        }
        return null;
    }

    public static function overview(): WP_REST_Response
    {
        $response = self::call("GET");
        $data = $response->get_data();
        if ($response->get_status() === 200 && is_array($data) && is_array($data["index"] ?? null)) {
            $data["index"] = array_merge($data["index"], self::changed_since((string) ($data["index"]["last_sync_at"] ?? "")));
            $response->set_data($data);
        }
        return $response;
    }

    public static function summary(): WP_REST_Response
    {
        return self::call("GET", "/summary");
    }

    public static function pages(WP_REST_Request $request): WP_REST_Response
    {
        $q = mb_substr(sanitize_text_field((string) ($request->get_param("q") ?? "")), 0, 200);
        $query = ["limit" => max(1, min(200, (int) ($request->get_param("limit") ?? 50)))];
        if ($q !== "") {
            $query["q"] = $q;
        }
        return self::call("GET", "/pages?" . http_build_query($query, "", "&", PHP_QUERY_RFC3986));
    }

    public static function suggestions(): WP_REST_Response
    {
        return self::call("GET", "/tests/suggestions");
    }

    public static function keep(WP_REST_Request $request): WP_REST_Response
    {
        return self::send_questions($request, "/tests");
    }

    public static function dismiss(WP_REST_Request $request): WP_REST_Response
    {
        return self::send_questions($request, "/tests/dismiss");
    }

    public static function run(): WP_REST_Response
    {
        // Up to 50 searches, a few at a time: longer than a plain read.
        return self::call("POST", "/tests/run", [], 60);
    }

    public static function set_expected(WP_REST_Request $request): WP_REST_Response
    {
        $url = self::page_url($request->get_json_params()["expected_url"] ?? "");
        if ($url === "") {
            return new WP_REST_Response(["error" => "Scegli la pagina che deve rispondere."], 422);
        }
        return self::call("PUT", "/tests/" . absint($request["id"] ?? 0), ["expected_url" => $url]);
    }

    public static function remove(WP_REST_Request $request): WP_REST_Response
    {
        return self::call("DELETE", "/tests/" . absint($request["id"] ?? 0));
    }

    public static function reviewed(WP_REST_Request $request): WP_REST_Response
    {
        $raw = $request->get_json_params()["urls"] ?? null;
        $urls = [];
        foreach (is_array($raw) ? array_slice($raw, 0, 50) : [] as $value) {
            $url = self::page_url($value);
            if ($url !== "" && !in_array($url, $urls, true)) {
                $urls[] = $url;
            }
        }
        if (!$urls) {
            return new WP_REST_Response(["error" => "Nessuna pagina indicata."], 422);
        }
        return self::call("POST", "/stale/reviewed", ["urls" => $urls]);
    }

    /**
     * Published pages and posts changed in WordPress after the last sync, in the
     * scope the sync reads (AlphaRecall_Content_Sync): how many (up to
     * CHANGED_SCAN), the newest few by name, and whether the automatic sync is
     * already queued for them.
     */
    public static function changed_since(string $last_sync_at): array
    {
        $none = ["changed_since_sync" => 0, "changed_more" => false, "changed_pages" => [], "sync_scheduled" => false];
        $since = $last_sync_at !== "" ? strtotime($last_sync_at) : false;
        if ($since === false || !class_exists("AlphaRecall_Content_Sync")) {
            return $none;
        }
        $scope = AlphaRecall_Content_Sync::scope();
        $types = array_values(array_filter([$scope["include_pages"] ? "page" : "", $scope["include_posts"] ? "post" : ""]));
        if (!$types) {
            return $none;
        }
        $ids = get_posts([
            "post_type" => $types,
            "post_status" => "publish",
            "date_query" => [["column" => "post_modified_gmt", "after" => gmdate("Y-m-d H:i:s", $since)]],
            "post__not_in" => AlphaRecall_Content_Sync::excluded_page_ids(AlphaRecall_Settings::get_options()),
            "posts_per_page" => self::CHANGED_SCAN + 1,
            "orderby" => "modified",
            "order" => "DESC",
            "fields" => "ids",
            "no_found_rows" => true,
            "suppress_filters" => true,
        ]);
        $ids = array_map("intval", is_array($ids) ? $ids : []);
        $pages = [];
        foreach (array_slice($ids, 0, self::CHANGED_SHOWN) as $id) {
            $pages[] = ["title" => wp_strip_all_tags((string) get_the_title($id)), "url" => (string) get_permalink($id)];
        }
        return [
            "changed_since_sync" => min(count($ids), self::CHANGED_SCAN),
            "changed_more" => count($ids) > self::CHANGED_SCAN,
            "changed_pages" => $pages,
            "sync_scheduled" => (bool) wp_next_scheduled(AlphaRecall_Content_Sync::SYNC_HOOK),
        ];
    }

    /** Questions as the API reads them: text, the expected page's address, where it came from. */
    private static function send_questions(WP_REST_Request $request, string $path): WP_REST_Response
    {
        $raw = $request->get_json_params()["questions"] ?? null;
        $questions = [];
        foreach (is_array($raw) ? array_slice($raw, 0, self::MAX_QUESTIONS) : [] as $item) {
            if (!is_array($item)) {
                continue;
            }
            $text = mb_substr(sanitize_text_field(is_string($item["question"] ?? null) ? $item["question"] : ""), 0, self::MAX_QUESTION_CHARS);
            $url = self::page_url($item["expected_url"] ?? "");
            if ($text === "" || $url === "") {
                return new WP_REST_Response(["error" => "Scrivi la domanda e scegli la pagina che deve rispondere."], 422);
            }
            $origin = is_string($item["origin"] ?? null) && in_array($item["origin"], self::ORIGINS, true) ? $item["origin"] : "manual";
            $questions[] = ["question" => $text, "expected_url" => $url, "origin" => $origin];
        }
        if (!$questions) {
            return new WP_REST_Response(["error" => "Nessuna domanda indicata."], 422);
        }
        // Each kept question is run at once.
        return self::call("POST", $path, ["questions" => $questions], 60);
    }

    private static function page_url(mixed $value): string
    {
        return is_string($value) ? mb_substr(esc_url_raw(trim($value), ["http", "https"]), 0, 2048) : "";
    }

    /** One call to the tenant's /quality API; a 4xx keeps its status, Italian text and code. */
    private static function call(string $method, string $path = "", ?array $body = null, int $timeout = 20): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->quality($tenant_id, $method, $path, $body, $timeout);
        if (is_wp_error($result)) {
            $data = $result->get_error_data();
            $status = is_array($data) ? (int) ($data["status"] ?? 0) : 0;
            $answer = ["error" => $result->get_error_message()];
            if (is_array($data) && is_string($data["code"] ?? null) && $data["code"] !== "") {
                $answer["code"] = $data["code"];
            }
            return new WP_REST_Response($answer, $status >= 400 && $status < 500 ? $status : 502);
        }
        $response = new WP_REST_Response($result);
        $response->header("Cache-Control", "private, no-store");
        return $response;
    }
}
