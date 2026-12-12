<?php

if (!defined("ABSPATH")) {
    exit;
}

/**
 * Inbox tools of every paid plan (0.7.0): the proxy to the tenant's /inbox-tools endpoints.
 *
 * Saved replies, the tags of the conversations and the satisfaction question asked after a
 * resolved case. Whoever works in Messaggi (administrators and the Team di supporto role)
 * reads the lists, tags a conversation and reads the satisfaction number; the list of saved
 * replies, renaming or deleting a tag and the question's settings are for administrators.
 * The plan is the API's to check: without it every call but the state answers 403 with the
 * Italian sentence and the code `inbox_tools_plan_required`.
 *
 * The acting user and the tenant come from the WordPress session (AlphaRecall_Client), never
 * from the browser; a body is rebuilt field by field before it goes up. The visitor's own
 * answer from the widget is AlphaRecall_Rest::visitor_csat.
 */
class AlphaRecall_Rest_Inbox_Tools
{
    private const NAME_CHARS = 80;
    private const BODY_CHARS = 4000;
    private const TAG_CHARS = 40;
    private const QUESTION_CHARS = 200;

    /** Method, route pattern, handler, permission: read by the REST registration and by the admin-ajax fallback. */
    private const ROUTES = [
        ["GET", "/inbox-tools", "state", "require_support"],
        ["GET", "/inbox-tools/threads/(?P<id>\\d+)", "thread", "require_support"],
        ["POST", "/inbox-tools/threads/(?P<id>\\d+)/tags", "add_thread_tag", "require_support"],
        ["DELETE", "/inbox-tools/threads/(?P<id>\\d+)/tags/(?P<tag_id>\\d+)", "remove_thread_tag", "require_support"],
        ["POST", "/inbox-tools/tags", "create_tag", "require_support"],
        ["PUT", "/inbox-tools/tags/(?P<id>\\d+)", "rename_tag", "require_admin"],
        ["DELETE", "/inbox-tools/tags/(?P<id>\\d+)", "delete_tag", "require_admin"],
        ["POST", "/inbox-tools/saved-replies", "create_saved_reply", "require_admin"],
        ["PUT", "/inbox-tools/saved-replies/(?P<id>\\d+)", "update_saved_reply", "require_admin"],
        ["DELETE", "/inbox-tools/saved-replies/(?P<id>\\d+)", "delete_saved_reply", "require_admin"],
        ["PUT", "/inbox-tools/csat-settings", "save_csat_settings", "require_admin"],
        ["GET", "/inbox-tools/csat-stats", "csat_stats", "require_support"],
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
     * The same routes for the admin-ajax fallback (AlphaRecall_Rest::ajax_route, hosts that
     * block /wp-json): [callback, permission callback], or null when the route is not one of
     * these. The ids in the path are set on the request.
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

    /**
     * What Messaggi reads once. Two things only WordPress knows are added: whether this
     * person may change the lists and the settings, and the name a saved reply signs with.
     */
    public static function state(): WP_REST_Response
    {
        $response = self::call("GET");
        $data = $response->get_data();
        if ($response->get_status() === 200 && is_array($data)) {
            $data["can_manage"] = current_user_can("manage_options") || current_user_can("alpharecall_admin");
            $data["operator"] = self::person();
            $response->set_data($data);
        }
        return $response;
    }

    public static function thread(WP_REST_Request $request): WP_REST_Response
    {
        return self::call("GET", "/threads/" . absint($request["id"] ?? 0));
    }

    public static function add_thread_tag(WP_REST_Request $request): WP_REST_Response
    {
        $body = $request->get_json_params();
        $tag_id = absint($body["tag_id"] ?? 0);
        $name = self::line($body["name"] ?? "", self::TAG_CHARS);
        if (!$tag_id && $name === "") {
            return new WP_REST_Response(["error" => "Scrivi il nome dell'etichetta."], 422);
        }
        return self::call("POST", "/threads/" . absint($request["id"] ?? 0) . "/tags", $tag_id ? ["tag_id" => $tag_id] : ["name" => $name]);
    }

    public static function remove_thread_tag(WP_REST_Request $request): WP_REST_Response
    {
        return self::call("DELETE", "/threads/" . absint($request["id"] ?? 0) . "/tags/" . absint($request["tag_id"] ?? 0));
    }

    public static function create_tag(WP_REST_Request $request): WP_REST_Response
    {
        return self::send_tag($request, "POST", "/tags");
    }

    public static function rename_tag(WP_REST_Request $request): WP_REST_Response
    {
        return self::send_tag($request, "PUT", "/tags/" . absint($request["id"] ?? 0));
    }

    public static function delete_tag(WP_REST_Request $request): WP_REST_Response
    {
        return self::call("DELETE", "/tags/" . absint($request["id"] ?? 0));
    }

    public static function create_saved_reply(WP_REST_Request $request): WP_REST_Response
    {
        return self::send_saved_reply($request, "POST", "/saved-replies");
    }

    public static function update_saved_reply(WP_REST_Request $request): WP_REST_Response
    {
        return self::send_saved_reply($request, "PUT", "/saved-replies/" . absint($request["id"] ?? 0));
    }

    public static function delete_saved_reply(WP_REST_Request $request): WP_REST_Response
    {
        return self::call("DELETE", "/saved-replies/" . absint($request["id"] ?? 0));
    }

    public static function save_csat_settings(WP_REST_Request $request): WP_REST_Response
    {
        $body = $request->get_json_params();
        $payload = [];
        if (is_bool($body["enabled"] ?? null)) {
            $payload["enabled"] = $body["enabled"];
        }
        if (is_string($body["question"] ?? null)) {
            $payload["question"] = self::line($body["question"], self::QUESTION_CHARS);
        }
        if (!$payload) {
            return new WP_REST_Response(["error" => "Nessuna impostazione indicata."], 422);
        }
        return self::call("PUT", "/csat-settings", $payload);
    }

    public static function csat_stats(WP_REST_Request $request): WP_REST_Response
    {
        $days = max(1, min(365, (int) ($request->get_param("days") ?? 30)));
        return self::call("GET", "/csat-stats?days=" . $days);
    }

    private static function send_tag(WP_REST_Request $request, string $method, string $path): WP_REST_Response
    {
        $name = self::line($request->get_json_params()["name"] ?? "", self::TAG_CHARS);
        if ($name === "") {
            return new WP_REST_Response(["error" => "Scrivi il nome dell'etichetta."], 422);
        }
        return self::call($method, $path, ["name" => $name]);
    }

    private static function send_saved_reply(WP_REST_Request $request, string $method, string $path): WP_REST_Response
    {
        $body = $request->get_json_params();
        $name = self::line($body["name"] ?? "", self::NAME_CHARS);
        $text = is_string($body["body"] ?? null) ? mb_substr(trim(sanitize_textarea_field($body["body"])), 0, self::BODY_CHARS) : "";
        if ($name === "") {
            return new WP_REST_Response(["error" => "Dai un nome alla risposta."], 422);
        }
        if ($text === "") {
            return new WP_REST_Response(["error" => "Scrivi il testo della risposta."], 422);
        }
        return self::call($method, $path, ["name" => $name, "body" => $text, "author_name" => self::person()]);
    }

    /** One line of plain text, cut at $max characters. */
    private static function line(mixed $value, int $max): string
    {
        return is_string($value) ? mb_substr(trim(sanitize_text_field($value)), 0, $max) : "";
    }

    /** The WordPress user's name as the team reads it. */
    private static function person(): string
    {
        $user = wp_get_current_user();
        $name = trim((string) ($user->display_name ?? ""));
        return mb_substr($name !== "" ? $name : (string) ($user->user_login ?? ""), 0, 255);
    }

    /** One call to the tenant's /inbox-tools API; a 4xx keeps its status, Italian text and code. */
    private static function call(string $method, string $path = "", ?array $body = null): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->inbox_tools($tenant_id, $method, $path, $body);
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
