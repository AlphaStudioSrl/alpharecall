<?php

if (!defined("ABSPATH")) {
    exit;
}

/**
 * Integrazioni e canali > Zapier (0.7.0): the proxy to the tenant's
 * /integrations/zapier endpoints.
 *
 * The site gets a token of its own for Zapier. The API answers it once, when it
 * is made, and this class passes it to the screen that once: WordPress never
 * stores it. Every answer is rebuilt field by field, so nothing the screen does
 * not show can pass through (a Zap's callback address is never among the API's
 * answers; here it could not pass even if it were).
 *
 * Administrators only (require_admin). The tenant comes from the WordPress
 * settings, never from the browser. While the service keeps Zapier switched off
 * the state answers `available: false` and every other route 503 with the API's
 * Italian sentence.
 */
class AlphaRecall_Rest_Zapier
{
    private const DELIVERIES_MAX = 50;

    /** Method, route pattern and handler: read by the REST registration and by the admin-ajax fallback. */
    private const ROUTES = [
        ["GET", "/integrations/zapier", "state"],
        ["PUT", "/integrations/zapier", "set_enabled"],
        ["DELETE", "/integrations/zapier", "disconnect"],
        ["POST", "/integrations/zapier/token", "token"],
        ["DELETE", "/integrations/zapier/token/previous", "revoke_previous"],
        ["GET", "/integrations/zapier/zaps", "zaps"],
        ["GET", "/integrations/zapier/deliveries", "deliveries"],
        ["POST", "/integrations/zapier/deliveries/(?P<id>\\d+)/replay", "replay"],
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

    public static function state(): WP_REST_Response
    {
        return self::answer(self::call("GET", "/state"), static function (array $data): array {
            $available = ($data["available"] ?? false) === true;
            $connection = $available && is_array($data["connection"] ?? null) ? self::connection($data["connection"]) : null;
            return [
                "available" => $available,
                "app_url" => $available ? self::zapier_address($data["app_url"] ?? null) : null,
                "connected" => $connection !== null && ($data["connected"] ?? false) === true,
                "connection" => $connection,
            ];
        });
    }

    /**
     * Makes the token, or replaces it. The one answer that carries it. `revoke_previous: true`
     * stops the replaced token at once (a leaked one) instead of leaving it 24 hours.
     */
    public static function token(WP_REST_Request $request): WP_REST_Response
    {
        $sent = $request->get_json_params();
        $revoke = is_array($sent) && ($sent["revoke_previous"] ?? false) === true;
        return self::answer(self::call("POST", "/token" . ($revoke ? "?revoke_previous=true" : ""), []), static function (array $data): array {
            $connection = self::connection($data);
            $token = $data["api_token"] ?? null;
            $connection["api_token"] = is_string($token) && preg_match('/^arz_[A-Za-z0-9_]{1,64}\.[A-Za-z0-9_-]{20,}$/', $token) === 1 ? $token : null;
            return $connection;
        });
    }

    /** The token replaced last stops working now, the site's Zaps keep running on the new one. */
    public static function revoke_previous(): WP_REST_Response
    {
        return self::answer(self::call("DELETE", "/token/previous"), [self::class, "connection"]);
    }

    public static function set_enabled(WP_REST_Request $request): WP_REST_Response
    {
        $sent = $request->get_json_params();
        if (!is_array($sent) || !array_key_exists("enabled", $sent)) {
            return new WP_REST_Response(["error" => "Richiesta non valida."], 422);
        }
        return self::answer(
            self::call("PUT", "", ["enabled" => rest_sanitize_boolean($sent["enabled"])]),
            [self::class, "connection"]
        );
    }

    public static function disconnect(): WP_REST_Response
    {
        return self::answer(self::call("DELETE"), static fn(array $data): array => []);
    }

    /** The Zaps that listen: trigger and state. */
    public static function zaps(): WP_REST_Response
    {
        return self::answer(self::call("GET", "/subscriptions"), static function (array $data): array {
            $items = [];
            foreach (is_array($data["items"] ?? null) ? $data["items"] : [] as $item) {
                if (!is_array($item)) {
                    continue;
                }
                $items[] = [
                    "id" => self::text($item["id"] ?? ""),
                    "event_type" => self::text($item["event_type"] ?? ""),
                    "status" => self::text($item["status"] ?? ""),
                    "last_success_at" => self::text_or_null($item["last_success_at"] ?? null),
                    "last_error_at" => self::text_or_null($item["last_error_at"] ?? null),
                ];
            }
            return ["items" => $items, "total" => count($items)];
        });
    }

    public static function deliveries(WP_REST_Request $request): WP_REST_Response
    {
        $limit = max(1, min(self::DELIVERIES_MAX, (int) ($request->get_param("limit") ?: 10)));
        return self::answer(self::call("GET", "/deliveries?limit=" . $limit), static function (array $data): array {
            $items = [];
            foreach (is_array($data["items"] ?? null) ? $data["items"] : [] as $item) {
                if (is_array($item)) {
                    $items[] = self::delivery($item);
                }
            }
            return ["items" => $items, "total" => (int) ($data["total"] ?? count($items))];
        });
    }

    /** "Invia di nuovo" on one delivery of this site. */
    public static function replay(WP_REST_Request $request): WP_REST_Response
    {
        $id = (int) $request->get_param("id");
        if ($id <= 0) {
            return new WP_REST_Response(["error" => "Invio non trovato."], 404);
        }
        return self::answer(self::call("POST", "/deliveries/" . $id . "/replay", []), [self::class, "delivery"]);
    }

    /** The site's Zapier account as the screen reads it. Never the token. */
    public static function connection(array $data): array
    {
        return [
            "status" => self::text($data["status"] ?? ""),
            "has_api_token" => ($data["has_api_token"] ?? false) === true,
            "api_token" => null,
            "subscriptions_count" => max(0, (int) ($data["subscriptions_count"] ?? 0)),
            "active_subscriptions_count" => max(0, (int) ($data["active_subscriptions_count"] ?? 0)),
            "previous_token_expires_at" => self::text_or_null($data["previous_token_expires_at"] ?? null),
            "last_success_at" => self::text_or_null($data["last_success_at"] ?? null),
            "last_error_at" => self::text_or_null($data["last_error_at"] ?? null),
            "created_at" => self::text($data["created_at"] ?? ""),
            "updated_at" => self::text($data["updated_at"] ?? ""),
        ];
    }

    public static function delivery(array $item): array
    {
        $status = $item["response_status"] ?? null;
        $skipped = $item["skipped"] ?? null;
        return [
            "id" => (int) ($item["id"] ?? 0),
            "subscription_id" => self::text($item["subscription_id"] ?? ""),
            "event_type" => self::text($item["event_type"] ?? ""),
            "status" => self::text($item["status"] ?? ""),
            "attempt_count" => max(0, (int) ($item["attempt_count"] ?? 0)),
            "response_status" => is_int($status) ? $status : null,
            // The API's own sentence (English, written for a log): the screen reads only whether it names a pause.
            "error" => is_string($item["error"] ?? null) ? (stripos($item["error"], "disabled") !== false ? "disabled" : "failed") : null,
            "skipped" => in_array($skipped, ["test", "unavailable"], true) ? $skipped : null,
            "delivered_at" => self::text_or_null($item["delivered_at"] ?? null),
            "created_at" => self::text($item["created_at"] ?? ""),
        ];
    }

    /** One short value on one line, or "". */
    private static function text(mixed $value): string
    {
        return is_string($value) && strlen($value) <= 128 && preg_match('/^[A-Za-z0-9 ._:+\-]*$/', $value) === 1 ? $value : "";
    }

    private static function text_or_null(mixed $value): ?string
    {
        $text = self::text($value);
        return $text === "" ? null : $text;
    }

    /** An https address on Zapier's own site, or null. */
    private static function zapier_address(mixed $value): ?string
    {
        if (!is_string($value) || strlen($value) > 500) {
            return null;
        }
        $parts = wp_parse_url($value);
        $host = is_array($parts) ? strtolower((string) ($parts["host"] ?? "")) : "";
        $plain = is_array($parts) && ($parts["scheme"] ?? "") === "https" && !isset($parts["user"]) && !isset($parts["pass"]);
        return $plain && ($host === "zapier.com" || str_ends_with($host, ".zapier.com")) ? esc_url_raw($value) : null;
    }

    private static function call(string $method, string $path = "", ?array $body = null): array|WP_Error|WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        return AlphaRecall_Client::get_instance()->integration($tenant_id, "zapier", $method, $path, $body);
    }

    /** The API's answer rebuilt by $shape; its refusal with its own status and sentence. */
    private static function answer(array|WP_Error|WP_REST_Response $result, callable $shape): WP_REST_Response
    {
        if ($result instanceof WP_REST_Response) {
            return $result;
        }
        if (is_wp_error($result)) {
            $data = $result->get_error_data();
            $status = is_array($data) ? (int) ($data["status"] ?? 0) : 0;
            return new WP_REST_Response(
                ["error" => AlphaRecall_Rest::upstream_error_text($result)],
                $status >= 400 && $status < 500 || $status === 503 ? $status : 502
            );
        }
        $response = new WP_REST_Response($shape($result));
        $response->header("Cache-Control", "private, no-store");
        return $response;
    }
}
