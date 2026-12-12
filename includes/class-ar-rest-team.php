<?php

if (!defined("ABSPATH")) {
    exit;
}

/**
 * Team scale (0.7.0, Business plan): the proxy to the tenant's /team endpoints.
 *
 * Automatic assignment of support cases (who speaks the language, who handles the
 * topic, who is online), the team's hours and holidays, the first-reply and
 * resolution targets with their alerts, and the team report. Everything is the
 * API's; this class adds what only WordPress knows: who the people of the team are
 * (the Team di supporto role and the administrators), with their name and address.
 *
 * The settings and the report are for administrators; the rest is for whoever
 * answers conversations. The acting user and the tenant come from the WordPress
 * session (AlphaRecall_Client), never from the browser; a body is rebuilt field by
 * field before it goes up, and a member's name and address are read from their
 * WordPress record.
 */
class AlphaRecall_Rest_Team
{
    private const MAX_TOPICS = 12;
    private const MAX_KEYWORDS = 20;
    private const MAX_HOLIDAYS = 60;
    private const MAX_LANGUAGES = 12;
    private const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
    private const HOURS_MODES = ["always", "business", "custom"];

    /** Method, route pattern, handler, permission: read by the REST registration and by the admin-ajax fallback. */
    private const ROUTES = [
        ["GET", "/team/state", "state", "require_support"],
        ["PUT", "/team/settings", "save_settings", "require_admin"],
        ["PUT", "/team/members/(?P<id>\\d+)", "save_member", "require_support"],
        ["POST", "/team/presence", "presence", "require_support"],
        ["GET", "/team/targets", "targets", "require_support"],
        ["GET", "/team/alerts", "alerts", "require_support"],
        ["PUT", "/team/cases/(?P<id>\\d+)/topic", "set_case_topic", "require_support"],
        ["GET", "/team/reports", "reports", "require_admin"],
    ];

    /** Called from AlphaRecall_Rest::register_routes(). */
    public static function register(AlphaRecall_Rest $rest): void
    {
        foreach (self::ROUTES as [$method, $path, $handler, $permission]) {
            register_rest_route("alpharecall/v1", $path, [
                "methods" => $method,
                "permission_callback" => [$rest, $permission],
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
        foreach (self::ROUTES as [$route_method, $pattern, $handler, $permission]) {
            if ($route_method !== $method || preg_match("#^" . $pattern . "$#", $route, $matches) !== 1) {
                continue;
            }
            foreach ($matches as $key => $value) {
                if (is_string($key)) {
                    $request->set_param($key, (int) $value);
                }
            }
            return [[self::class, $handler], [$rest, $permission]];
        }
        return null;
    }

    /** The team's state, with the people WordPress knows: each has a row even before they tick anything. */
    public static function state(): WP_REST_Response
    {
        $response = self::call("GET", "/state");
        $data = $response->get_data();
        if ($response->get_status() === 200 && is_array($data) && !empty($data["available"])) {
            $data["people"] = array_values(self::people());
            $response->set_data($data);
        }
        return $response;
    }

    public static function save_settings(WP_REST_Request $request): WP_REST_Response
    {
        $body = $request->get_json_params();
        $response = self::call("PUT", "/settings", self::settings_body(is_array($body) ? $body : []));
        $data = $response->get_data();
        if ($response->get_status() === 200 && is_array($data) && !empty($data["available"])) {
            $data["people"] = array_values(self::people());
            $response->set_data($data);
        }
        return $response;
    }

    public static function save_member(WP_REST_Request $request): WP_REST_Response
    {
        $id = absint($request["id"] ?? 0);
        $people = self::people();
        if (!isset($people[$id])) {
            return new WP_REST_Response(["error" => "Questa persona non fa parte del team."], 404);
        }
        if ($id !== get_current_user_id() && !self::is_admin_user(wp_get_current_user())) {
            return new WP_REST_Response(["error" => "Puoi cambiare solo le tue lingue e i tuoi argomenti."], 403);
        }
        $body = $request->get_json_params();
        $body = is_array($body) ? $body : [];
        $user = get_userdata($id);
        $out = [
            "languages" => self::languages($body["languages"] ?? null),
            "topics" => self::ids($body["topics"] ?? null),
            "name" => $people[$id]["name"],
            "email" => is_object($user) ? (string) ($user->user_email ?? "") : "",
            "is_admin" => $people[$id]["is_admin"],
        ];
        if (array_key_exists("auto_assign", $body)) {
            $out["auto_assign"] = (bool) $body["auto_assign"];
        }
        return self::call("PUT", "/members/" . $id, $out);
    }

    /** The dashboard's heartbeat: this person is at the dashboard now (online false: they left it). */
    public static function presence(WP_REST_Request $request): WP_REST_Response
    {
        $body = $request->get_json_params();
        $online = !(is_array($body) && array_key_exists("online", $body) && !$body["online"]);
        return self::call("POST", "/presence", ["online" => $online, "name" => self::person_name(wp_get_current_user())], 8);
    }

    public static function targets(): WP_REST_Response
    {
        return self::call("GET", "/targets");
    }

    public static function alerts(): WP_REST_Response
    {
        return self::call("GET", "/alerts");
    }

    public static function set_case_topic(WP_REST_Request $request): WP_REST_Response
    {
        $body = $request->get_json_params();
        $topic = is_array($body) && is_string($body["topic"] ?? null) ? self::id($body["topic"]) : "";
        return self::call("PUT", "/cases/" . absint($request["id"] ?? 0) . "/topic", ["topic" => $topic !== "" ? $topic : null]);
    }

    public static function reports(WP_REST_Request $request): WP_REST_Response
    {
        $from = self::instant($request->get_param("from"));
        $to = self::instant($request->get_param("to"));
        if ($from === "" || $to === "") {
            return new WP_REST_Response(["error" => "Periodo non valido."], 422);
        }
        return self::call("GET", "/reports?" . http_build_query(["from" => $from, "to" => $to], "", "&", PHP_QUERY_RFC3986));
    }

    /** Who can own a case: the Team di supporto and the site's administrators, by WordPress user id. */
    public static function people(): array
    {
        $role = class_exists("AlphaRecall_Support_Role") ? AlphaRecall_Support_Role::ROLE : "alpharecall_support";
        $people = [];
        foreach (get_users(["role__in" => [$role, "administrator"], "orderby" => "display_name", "order" => "ASC"]) as $user) {
            $people[(int) $user->ID] = [
                "id" => (int) $user->ID,
                "name" => self::person_name($user),
                "is_admin" => self::is_admin_user($user),
                "is_self" => (int) $user->ID === get_current_user_id(),
            ];
        }
        return $people;
    }

    private static function person_name(object $user): string
    {
        $name = class_exists("AlphaRecall_Support_Role") ? AlphaRecall_Support_Role::public_name($user) : "";
        return mb_substr($name !== "" ? $name : (string) ($user->display_name ?? ""), 0, 255);
    }

    private static function is_admin_user(object $user): bool
    {
        return method_exists($user, "has_cap") && ($user->has_cap("manage_options") || $user->has_cap("alpharecall_admin"));
    }

    /** The settings as the API reads them: nothing else from the browser goes up. */
    private static function settings_body(array $body): array
    {
        $topics = [];
        foreach (is_array($body["topics"] ?? null) ? array_slice($body["topics"], 0, self::MAX_TOPICS) : [] as $item) {
            if (!is_array($item)) {
                continue;
            }
            $name = self::text($item["name"] ?? "", 40);
            if ($name === "") {
                continue;
            }
            $keywords = [];
            foreach (is_array($item["keywords"] ?? null) ? array_slice($item["keywords"], 0, self::MAX_KEYWORDS) : [] as $word) {
                $word = self::text($word, 40);
                if ($word !== "") {
                    $keywords[] = $word;
                }
            }
            $topic = ["name" => $name, "keywords" => $keywords];
            $id = is_string($item["id"] ?? null) ? self::id($item["id"]) : "";
            if ($id !== "") {
                $topic["id"] = $id;
            }
            $topics[] = $topic;
        }
        $hours = is_array($body["hours"] ?? null) ? $body["hours"] : [];
        $week = [];
        foreach (self::WEEKDAYS as $day) {
            $week[$day] = self::text(is_array($hours["week"] ?? null) ? ($hours["week"][$day] ?? "") : "", 120);
        }
        $holidays = [];
        foreach (is_array($hours["holidays"] ?? null) ? array_slice($hours["holidays"], 0, self::MAX_HOLIDAYS) : [] as $day) {
            if (is_string($day) && preg_match("/^\\d{4}-\\d{2}-\\d{2}$/", $day) === 1) {
                $holidays[] = $day;
            }
        }
        $targets = is_array($body["targets"] ?? null) ? $body["targets"] : [];
        $by_topic = [];
        foreach (is_array($targets["by_topic"] ?? null) ? array_slice($targets["by_topic"], 0, self::MAX_TOPICS, true) : [] as $key => $pair) {
            $key = self::id((string) $key);
            if ($key !== "" && is_array($pair)) {
                $by_topic[$key] = [
                    "first_reply_minutes" => self::minutes($pair["first_reply_minutes"] ?? null),
                    "resolution_minutes" => self::minutes($pair["resolution_minutes"] ?? null),
                ];
            }
        }
        return [
            "routing_enabled" => !empty($body["routing_enabled"]),
            "topics" => $topics,
            "hours" => [
                "mode" => in_array($hours["mode"] ?? "", self::HOURS_MODES, true) ? $hours["mode"] : "always",
                "week" => $week,
                "holidays" => $holidays,
            ],
            "targets" => [
                "first_reply_minutes" => self::minutes($targets["first_reply_minutes"] ?? null),
                "resolution_minutes" => self::minutes($targets["resolution_minutes"] ?? null),
                "warning_percent" => max(50, min(95, (int) ($targets["warning_percent"] ?? 80))),
                "advanced" => !empty($targets["advanced"]),
                // An empty PHP array is a JSON list: the API wants an object.
                "by_topic" => $by_topic ? $by_topic : new stdClass(),
            ],
        ];
    }

    private static function text(mixed $value, int $max): string
    {
        return is_string($value) || is_numeric($value) ? mb_substr(trim(sanitize_text_field((string) $value)), 0, $max) : "";
    }

    private static function id(string $value): string
    {
        return preg_match("/^[a-z0-9]{4,16}$/", $value) === 1 ? $value : "";
    }

    private static function ids(mixed $values): array
    {
        $out = [];
        foreach (is_array($values) ? array_slice($values, 0, self::MAX_TOPICS) : [] as $value) {
            $id = is_string($value) ? self::id($value) : "";
            if ($id !== "" && !in_array($id, $out, true)) {
                $out[] = $id;
            }
        }
        return $out;
    }

    private static function languages(mixed $values): array
    {
        $out = [];
        foreach (is_array($values) ? array_slice($values, 0, self::MAX_LANGUAGES) : [] as $value) {
            $code = is_string($value) ? strtolower(substr(trim($value), 0, 3)) : "";
            $code = preg_match("/^[a-z]{2,3}/", $code, $m) === 1 ? rtrim($m[0], "-_") : "";
            if (preg_match("/^[a-z]{2,3}$/", $code) === 1 && !in_array($code, $out, true)) {
                $out[] = $code;
            }
        }
        return $out;
    }

    private static function minutes(mixed $value): ?int
    {
        $minutes = is_numeric($value) ? (int) $value : 0;
        return $minutes > 0 ? min($minutes, 86400) : null;
    }

    /** An instant as the browser sends it (toISOString): "2026-12-01T00:00:00.000Z". */
    private static function instant(mixed $value): string
    {
        $text = is_string($value) ? trim($value) : "";
        return preg_match("/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,6})?Z$/", $text) === 1 ? $text : "";
    }

    /** One call to the tenant's /team API; a 4xx keeps its status, Italian text and code. */
    private static function call(string $method, string $path = "", ?array $body = null, int $timeout = 20): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->team($tenant_id, $method, $path, $body, $timeout);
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
