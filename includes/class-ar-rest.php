<?php

if (!defined("ABSPATH")) {
    exit;
}

// The shop nudge settings (0.5.0) are sanitized, stripped and read for the page here.
require_once __DIR__ . "/class-ar-shop-nudge.php";
require_once __DIR__ . "/class-ar-shop-cart.php";

class AlphaRecall_Rest
{
    private static ?AlphaRecall_Rest $instance = null;
    private const CHAT_RATE_LIMIT_WINDOW = 60;
    private const CHAT_RATE_LIMIT_PER_IP = 60;
    private const CHAT_RATE_LIMIT_PER_SIG = 120;
    /**
     * Sessions minted per address a minute (POST /chat-session, GET /chat-signature).
     * The widget asks once per browser tab and then about once an hour.
     */
    // New sessions per address (IPv6: per /64) a minute. Renewals of a session this
    // site issued are counted per session instead: behind a reverse proxy with no
    // trusted proxy set, every visitor shares one REMOTE_ADDR.
    private const SESSION_RATE_LIMIT_PER_IP = 120;
    private const SESSION_RENEWALS_PER_SESSION = 30;
    /**
     * A proxy's own address (no header got past it, see is_proxy_address()) is
     * every visitor's: its address bucket is a site-wide ceiling this many times
     * the per-visitor limit, so one client cannot lock the site out (S077). The
     * signature and device buckets keep the per-visitor limits.
     */
    public const SHARED_ADDRESS_FACTOR = 10;
    /** The open chat asks for new messages every few seconds: its limit is counted with as few writes as possible. */
    private const POLL_SCOPE = "chat_messages";
    /** Peers that are a proxy of the host's own network: nobody on the internet arrives from them. */
    private const INTERNAL_RANGES = ["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "::1/128", "fc00::/7"];
    /** Cloudflare's edge (https://www.cloudflare.com/ips/): it writes CF-Connecting-IP itself. */
    private const CLOUDFLARE_RANGES = [
        "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
        "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
        "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
        "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
    ];
    /** The largest body a public chat route reads, the stream (AlphaRecall_Chat) included. */
    public const PUBLIC_MAX_BODY_BYTES = 262144;
    private const ANALYTICS_KINDS = ["conversation", "tool_use", "workflow_invocation"];
    private const ANALYTICS_MAX_DEPTH = 4;
    private const ANALYTICS_MAX_KEYS = 32;
    private const ANALYTICS_MAX_KEY_LENGTH = 64;
    private const ANALYTICS_MAX_STRING_LENGTH = 512;
    private const ANALYTICS_MAX_DATA_BYTES = 2048;
    private const ANALYTICS_MAX_PENDING_EVENTS = 100;
    /** Retry-After for a 429 whose origin gave none (the API limiters count per minute). */
    private const DEFAULT_RETRY_AFTER = 60;
    /**
     * Seconds the chat proxy waits for an answer. A long answer (a table, a
     * list of 40 questions) takes 40-60 s to generate; the old 20 s default
     * turned every one of them into a bare 502. Kept under the ~100 s that a
     * CDN or proxy in front of WordPress allows (Cloudflare answers 524 at
     * 100 s), so this proxy's own coded 504 is what reaches the browser.
     */
    private const CHAT_TIMEOUT = 90;
    /** Machine codes on every 429 body (app/errors.py): the client classifies by these, never by text. */
    private const RATE_LIMIT_CODES = ["rate_limited", "rate_limited_global", "quota_exceeded"];
    /** API 403 codes whose detail is written for the dashboard user (app/security.py, app/main.py). */
    private const USER_FACING_403_CODES = ["support_team_plan_required", "support_profile_limit", "copilot_plan_required", "copilot_cap_reached", "inbox_tools_plan_required", "team_scale_plan_required"];
    /** Codes of the e-mail code before a first plan (app/purchase_approval.py): their Italian detail and status reach the Piano page. */
    private const PURCHASE_CODE_CODES = ["purchase_code_required", "purchase_code_rate_limited", "purchase_code_wrong", "purchase_code_expired", "purchase_code_locked", "purchase_email_invalid"];
    /** Where the Piano page's request form goes (the mailbox behind supporto@, the address Impostazioni shows). */
    private const UPGRADE_REQUEST_EMAIL = "support@alpha-studio.io";
    /** The 409 after which a billing request ID can never succeed. */
    private const BILLING_REQUEST_SPENT = "billing_request_spent";
    /** Seconds until the local limiter that refused this request admits it again. */
    private int $local_retry_after = 0;

    public static function get_instance(): AlphaRecall_Rest
    {
        if (!self::$instance) {
            self::$instance = new AlphaRecall_Rest();
        }
        return self::$instance;
    }

    private function __construct()
    {
        add_action("rest_api_init", [$this, "register_routes"]);
        add_filter("rest_post_dispatch", [$this, "relay_rate_limit"], 10, 3);
        add_action("alpharecall_log_analytics", [$this, "handle_log_analytics"], 10, 2);
        add_action("wp_ajax_alpharecall_admin", [$this, "ajax_admin"]);
        add_filter("rest_request_before_callbacks", [$this, "refuse_oversized_body"], 10, 3);
        add_action("wp_ajax_alpharecall_support_stream", [$this, "support_chat_stream"]);
    }

    public function register_routes(): void
    {
        register_rest_route("alpharecall/v1", "/health", [
            "methods" => "GET",
            "permission_callback" => "__return_true",
            "callback" => [$this, "health"],
        ]);

        register_rest_route("alpharecall/v1", "/settings", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "get_settings"],
        ]);

        register_rest_route("alpharecall/v1", "/settings", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "update_settings"],
        ]);

        register_rest_route("alpharecall/v1", "/bootstrap", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "bootstrap_website"],
        ]);

        register_rest_route("alpharecall/v1", "/dashboard", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "dashboard"],
        ]);

        register_rest_route("alpharecall/v1", "/performance-report", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "performance_report"],
        ]);

        register_rest_route("alpharecall/v1", "/knowledge-gaps", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "knowledge_gaps"],
        ]);

        register_rest_route("alpharecall/v1", "/knowledge-gaps/status", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "update_knowledge_gaps"],
        ]);

        register_rest_route("alpharecall/v1", "/top-questions", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "top_questions"],
        ]);

        register_rest_route("alpharecall/v1", "/ingestion", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "run_ingestion"],
        ]);

        register_rest_route("alpharecall/v1", "/ingestion", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "list_ingestions"],
        ]);

        register_rest_route("alpharecall/v1", "/documents", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "list_documents"],
        ]);

        register_rest_route("alpharecall/v1", "/documents/(?P<source_id>[^/]+)", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_document"],
        ]);

        register_rest_route("alpharecall/v1", "/knowledge/stats", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "knowledge_stats"],
        ]);

        register_rest_route("alpharecall/v1", "/knowledge-upload", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "upload_knowledge"],
        ]);

        register_rest_route("alpharecall/v1", "/knowledge-upload-pdf", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "upload_knowledge_pdf"],
        ]);

        register_rest_route("alpharecall/v1", "/business-profile", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "save_business_profile"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-config", [
            "methods" => "GET",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "chat_config"],
        ]);

        // The widget's session (0.2.7): pages carry no per-visitor value, so the
        // widget asks here when the chat is wanted. The callback enforces the
        // audience, same-origin access and a per-address rate limit; the
        // returned capability is still not visitor authentication.
        register_rest_route("alpharecall/v1", "/chat-session", [
            "methods" => "POST",
            "permission_callback" => "__return_true",
            "callback" => [$this, "chat_session"],
        ]);

        // Assistente > Prova, and widget code from before 0.2.7 still cached in a browser.
        register_rest_route("alpharecall/v1", "/chat-signature", [
            "methods" => "GET",
            "permission_callback" => "__return_true",
            "callback" => [$this, "refresh_chat_signature"],
        ]);

        register_rest_route("alpharecall/v1", "/chat", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "chat"],
        ]);

        // The widget's Stop and Prova's "Ricomincia": stop the question the
        // browser just abandoned (the proxy above cannot tell the API itself).
        register_rest_route("alpharecall/v1", "/chat/cancel", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "chat_cancel"],
        ]);

        register_rest_route("alpharecall/v1", "/tenant-settings", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "get_tenant_settings"],
        ]);

        register_rest_route("alpharecall/v1", "/tenant-settings", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "update_tenant_settings"],
        ]);

        register_rest_route("alpharecall/v1", "/integrations/google-calendar", [
            ["methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "get_google_calendar_integration"]],
            ["methods" => "PUT", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "update_google_calendar_integration"]],
            ["methods" => "DELETE", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "delete_google_calendar_integration"]],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/google-calendar/oauth/start", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "start_google_calendar_oauth"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/google-calendar/test", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "test_google_calendar_integration"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/google-calendar/metadata", [
            "methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "get_google_calendar_metadata"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/google-calendar/sync", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "sync_google_calendar_integration"],
        ]);

        register_rest_route("alpharecall/v1", "/integrations/woocommerce", [
            ["methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "get_woocommerce_integration"]],
            ["methods" => "PUT", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "update_woocommerce_integration"]],
            ["methods" => "DELETE", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "delete_woocommerce_integration"]],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/woocommerce/test", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "test_woocommerce_integration"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/woocommerce/sync", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "sync_woocommerce_integration"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/woocommerce/sync-status", [
            "methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "woocommerce_sync_status"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/woocommerce/order-lookup", [
            "methods" => "POST", "permission_callback" => [$this, "verify_woocommerce_tool_request"], "callback" => [$this, "woocommerce_order_lookup"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/woocommerce/customer-orders", [
            "methods" => "POST", "permission_callback" => [$this, "verify_woocommerce_tool_request"], "callback" => [$this, "woocommerce_customer_orders"],
        ]);
        // Statistiche: products the visitors added to the cart from the chat, counted in this site.
        register_rest_route("alpharecall/v1", "/shop-cart/stats", [
            "methods" => "GET", "permission_callback" => [$this, "require_support"], "callback" => [$this, "shop_cart_stats"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/woocommerce/cart-link", [
            "methods" => "POST", "permission_callback" => [$this, "verify_woocommerce_tool_request"], "callback" => [$this, "woocommerce_cart_link"],
        ]);
        // Product help (0.5.0): variants, stock and comparison; shipping cost by postcode. Read-only.
        register_rest_route("alpharecall/v1", "/integrations/woocommerce/product-details", [
            "methods" => "POST", "permission_callback" => [$this, "verify_woocommerce_tool_request"], "callback" => [$this, "woocommerce_product_details"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/woocommerce/shipping-quote", [
            "methods" => "POST", "permission_callback" => [$this, "verify_woocommerce_tool_request"], "callback" => [$this, "woocommerce_shipping_quote"],
        ]);

        // Calendly and Zendesk (Integrazioni e canali): a thin proxy, administrators only.
        register_rest_route("alpharecall/v1", "/integrations/calendly", [
            ["methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "get_calendly_integration"]],
            ["methods" => "PUT", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "update_calendly_integration"]],
            ["methods" => "DELETE", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "delete_calendly_integration"]],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/calendly/oauth/start", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "start_calendly_oauth"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/calendly/event-types", [
            "methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "get_calendly_event_types"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/calendly/test", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "test_calendly_integration"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/zendesk", [
            ["methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "get_zendesk_integration"]],
            ["methods" => "PUT", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "update_zendesk_integration"]],
            ["methods" => "DELETE", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "delete_zendesk_integration"]],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/zendesk/oauth/start", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "start_zendesk_oauth"],
        ]);
        register_rest_route("alpharecall/v1", "/integrations/zendesk/test", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "test_zendesk_integration"],
        ]);

        // Staff alerts on Telegram and Slack (Integrazioni e canali).
        register_rest_route("alpharecall/v1", "/staff-alerts", [
            "methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "get_staff_alerts"],
        ]);
        register_rest_route("alpharecall/v1", "/staff-alerts/deliveries", [
            "methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "list_staff_alert_deliveries"],
        ]);
        register_rest_route("alpharecall/v1", "/staff-alerts/telegram/connect", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "start_staff_alert_telegram"],
        ]);
        register_rest_route("alpharecall/v1", "/staff-alerts/slack/connect", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "start_staff_alert_slack"],
        ]);
        register_rest_route("alpharecall/v1", "/staff-alerts/slack/channels", [
            "methods" => "GET", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "list_staff_alert_slack_channels"],
        ]);
        register_rest_route("alpharecall/v1", "/staff-alerts/(?P<channel>telegram|slack)", [
            ["methods" => "PUT", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "update_staff_alert_channel"]],
            ["methods" => "DELETE", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "delete_staff_alert_channel"]],
        ]);
        register_rest_route("alpharecall/v1", "/staff-alerts/(?P<channel>telegram|slack)/test", [
            "methods" => "POST", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "test_staff_alert_channel"],
        ]);

        register_rest_route("alpharecall/v1", "/weekly-report/test", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "send_weekly_report_test"],
        ]);

        register_rest_route("alpharecall/v1", "/tenant-retention", [
            "methods" => "PATCH",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "update_tenant_retention"],
        ]);

        // Helpdesk: register specific sub-routes BEFORE generic routes
        register_rest_route("alpharecall/v1", "/helpdesk/reorder", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "reorder_helpdesk"],
        ]);

        register_rest_route("alpharecall/v1", "/helpdesk/generate", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "generate_helpdesk"],
        ]);

        register_rest_route("alpharecall/v1", "/helpdesk/import", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "import_helpdesk"],
        ]);

        register_rest_route("alpharecall/v1", "/branding/detect", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "detect_branding"],
            "args" => [
                "force" => [
                    "type" => "boolean",
                    "default" => false,
                    "sanitize_callback" => "rest_sanitize_boolean",
                ],
            ],
        ]);

        register_rest_route("alpharecall/v1", "/persona/generate", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "generate_persona"],
        ]);

        register_rest_route("alpharecall/v1", "/helpdesk", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "list_helpdesk"],
        ]);

        register_rest_route("alpharecall/v1", "/helpdesk", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "create_helpdesk"],
        ]);

        register_rest_route("alpharecall/v1", "/helpdesk/(?P<id>\\d+)", [
            "methods" => ["POST", "PUT"],
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "update_helpdesk"],
        ]);

        register_rest_route("alpharecall/v1", "/helpdesk/(?P<id>\\d+)", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_helpdesk"],
        ]);

        // Helpdesk categories
        register_rest_route("alpharecall/v1", "/helpdesk/categories", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "list_helpdesk_categories"],
        ]);

        register_rest_route("alpharecall/v1", "/helpdesk/categories", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "create_helpdesk_category"],
        ]);

        register_rest_route("alpharecall/v1", "/helpdesk/categories/(?P<id>\\d+)", [
            "methods" => ["POST", "PUT"],
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "update_helpdesk_category"],
        ]);

        register_rest_route("alpharecall/v1", "/helpdesk/categories/(?P<id>\\d+)", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_helpdesk_category"],
        ]);

        // Support profiles
        register_rest_route("alpharecall/v1", "/support-profiles", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "list_support_profiles"],
        ]);

        register_rest_route("alpharecall/v1", "/support-profiles/limit", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "support_profiles_limit"],
        ]);

        register_rest_route("alpharecall/v1", "/support-profiles", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "create_support_profile"],
        ]);

        register_rest_route("alpharecall/v1", "/support-profiles/(?P<id>\\d+)", [
            "methods" => ["POST", "PUT"],
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "update_support_profile"],
        ]);

        register_rest_route("alpharecall/v1", "/support-profiles/(?P<id>\\d+)", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_support_profile"],
        ]);

        // The old team panel's access rows (Impostazioni > Team, legacy-access-section.tsx):
        // listed and removed only; who is in the team is /support-team, the member's settings
        // are the PUT of class-ar-rest-team.php.
        register_rest_route("alpharecall/v1", "/team/members", [
            // Listing is gated server-side to active members / team.manage.
            "methods"             => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback"            => [$this, "team_list_members"],
        ]);
        register_rest_route("alpharecall/v1", "/team/members/(?P<id>\\d+)", [
            // Owner-only (manage_options); the backend also enforces team.manage.
            "methods"             => "DELETE",
            "permission_callback" => [$this, "require_wp_admin"],
            "callback"            => [$this, "team_delete_member"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-threads", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "list_chat_threads"],
        ]);

        // Le persone (Messaggi): the people list and one person with their timeline.
        register_rest_route("alpharecall/v1", "/people", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "list_people"],
        ]);

        register_rest_route("alpharecall/v1", "/people/(?P<person>[vt][0-9]{1,10})", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "get_person"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-threads/counts", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "chat_thread_counts"],
        ]);
        // Team scale (0.7.0, Business): its routes live in class-ar-rest-team.php.
        if (class_exists("AlphaRecall_Rest_Team")) {
            AlphaRecall_Rest_Team::register($this);
        }
        // Inbox tools (0.7.0, every paid plan): its routes live in class-ar-rest-inbox-tools.php.
        if (class_exists("AlphaRecall_Rest_Inbox_Tools")) {
            AlphaRecall_Rest_Inbox_Tools::register($this);
        }
        // Addestramento > Qualità (0.6.0): its routes live in class-ar-rest-quality.php.
        if (class_exists("AlphaRecall_Rest_Quality")) {
            AlphaRecall_Rest_Quality::register($this);
        }
        // Zapier (0.7.0, Integrazioni e canali): its routes live in class-ar-rest-zapier.php.
        if (class_exists("AlphaRecall_Rest_Zapier")) {
            AlphaRecall_Rest_Zapier::register($this);
        }
        // The bell and the Inbox count in one request (notifications_summary).
        // Same permission as each route it stands for; those routes stay.
        register_rest_route("alpharecall/v1", "/notifications/summary", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "notifications_summary"],
        ]);
        register_rest_route("alpharecall/v1", "/chat-threads/read", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "read_chat_threads"],
        ]);

        // Bulk actions of the admin lists (feat-029): one request per batch,
        // each with the permission of the single action it stands for.
        register_rest_route("alpharecall/v1", "/chat-threads/bulk", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "bulk_chat_threads"],
        ]);
        register_rest_route("alpharecall/v1", "/requests/bulk-status", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "bulk_request_status"],
        ]);
        register_rest_route("alpharecall/v1", "/requests/bulk-delete", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "bulk_request_delete"],
        ]);
        register_rest_route("alpharecall/v1", "/visitors/bulk", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "bulk_visitors"],
        ]);
        register_rest_route("alpharecall/v1", "/gdpr/visitors/bulk-erase", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_wp_admin"],
            "callback" => [$this, "gdpr_bulk_erase_visitors"],
        ]);
        register_rest_route("alpharecall/v1", "/documents/bulk-delete", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "bulk_delete_documents"],
        ]);
        register_rest_route("alpharecall/v1", "/helpdesk/bulk", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "bulk_helpdesk"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "get_chat_thread"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)/favorite", [
            "methods" => "PUT",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "favorite_chat_thread"],
        ]);
        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)/read", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "read_chat_thread"],
        ]);
        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)/spam", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "label_chat_thread_spam"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)/messages", [
            "methods" => "GET",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "list_chat_thread_messages"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)/messages", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "create_chat_thread_message"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)/generate-title", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "generate_chat_thread_title"],
        ]);

        // GDPR Phase 1 — DSR proxy routes.
        // Admin-only: the RBAC model reserves gdpr.manage for owner/admin, so the
        // support role must not be able to export or erase visitor personal data.
        // By visitor id: the visitor's bearer token stays server-side, never in a URL.
        register_rest_route("alpharecall/v1", "/gdpr/visitors/by-id/(?P<id>\\d+)/export", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_wp_admin"],
            "callback" => [$this, "gdpr_export_visitor_by_id"],
        ]);
        register_rest_route("alpharecall/v1", "/gdpr/visitors/by-id/(?P<id>\\d+)/erase", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_wp_admin"],
            "callback" => [$this, "gdpr_erase_visitor_by_id"],
        ]);
        register_rest_route("alpharecall/v1", "/gdpr/visitors/by-id/(?P<id>\\d+)/rectify", [
            "methods" => "PATCH",
            "permission_callback" => [$this, "require_wp_admin"],
            "callback" => [$this, "gdpr_rectify_visitor_by_id"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)", [
            "methods" => "PATCH",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "update_chat_thread"],
        ]);

        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)", [
            "methods" => "DELETE",
            // Owner 2026-12-13: only administrators delete a conversation, as for requests and contacts.
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_chat_thread"],
        ]);

        // The orders of a conversation's verified shopper (Messaggi, read-only).
        register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)/orders", [
            "methods" => "GET", "permission_callback" => [$this, "require_support"], "callback" => [$this, "get_conversation_orders"],
        ]);

        // Staff copilot (Messaggi): suggested reply, handoff summary, translation both ways.
        foreach ([
            ["GET", "", "get_copilot"], ["POST", "/suggest", "copilot_suggest"],
            ["POST", "/summary", "copilot_write_summary"], ["PUT", "/summary", "copilot_save_summary"],
            ["POST", "/translate", "copilot_translate"], ["POST", "/translate-reply", "copilot_translate_reply"],
            ["POST", "/originals", "copilot_keep_original"],
        ] as [$copilot_method, $copilot_path, $copilot_callback]) {
            register_rest_route("alpharecall/v1", "/chat-threads/(?P<id>\\d+)/copilot" . $copilot_path, [
                "methods" => $copilot_method, "permission_callback" => [$this, "require_support"], "callback" => [$this, $copilot_callback],
            ]);
        }
        // Support cases (Messaggi): the case of a conversation, notes, ownership, e-mail resend.
        register_rest_route("alpharecall/v1", "/cases", [
            "methods" => "GET", "permission_callback" => [$this, "require_support"], "callback" => [$this, "list_cases"],
        ]);
        register_rest_route("alpharecall/v1", "/cases/assignees", [
            "methods" => "GET", "permission_callback" => [$this, "require_support"], "callback" => [$this, "list_case_assignees"],
        ]);
        register_rest_route("alpharecall/v1", "/cases/by-conversation/(?P<id>\\d+)", [
            "methods" => "GET", "permission_callback" => [$this, "require_support"], "callback" => [$this, "get_conversation_case"],
        ]);
        register_rest_route("alpharecall/v1", "/cases/(?P<id>\\d+)/notes", [
            "methods" => "POST", "permission_callback" => [$this, "require_support"], "callback" => [$this, "add_case_note"],
        ]);
        register_rest_route("alpharecall/v1", "/cases/(?P<id>\\d+)/claim", [
            "methods" => "POST", "permission_callback" => [$this, "require_support"], "callback" => [$this, "claim_case"],
        ]);
        register_rest_route("alpharecall/v1", "/cases/(?P<id>\\d+)/assign", [
            "methods" => "POST", "permission_callback" => [$this, "require_support"], "callback" => [$this, "assign_case"],
        ]);
        register_rest_route("alpharecall/v1", "/cases/(?P<id>\\d+)/emails/(?P<email>\\d+)/resend", [
            "methods" => "POST", "permission_callback" => [$this, "require_support"], "callback" => [$this, "resend_case_email"],
        ]);
        // The link in a case e-mail (?alpharecall_case=<token>): public, like visitor-register.
        register_rest_route("alpharecall/v1", "/visitor/case-link", [
            "methods" => "POST", "permission_callback" => [$this, "verify_public_request"], "callback" => [$this, "visitor_case_link"],
        ]);

        // Richieste: support agents read the records and change their status
        // (status_only_for_support); deleting, bulk deletes and the other tool
        // routes stay with admins.
        register_rest_route("alpharecall/v1", "/tools/appointments", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "list_appointments"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/appointments/(?P<id>\\d+)", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "update_appointment"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/appointments/(?P<id>\\d+)", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_appointment"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/appointments", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_all_appointments"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/leads", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "list_leads"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/leads/(?P<id>\\d+)", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "update_lead"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/leads/(?P<id>\\d+)", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_lead"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/leads", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_all_leads"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/escalations", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "list_escalations"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/escalations/(?P<id>\\d+)", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "update_escalation"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/escalations/(?P<id>\\d+)", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_escalation"],
        ]);

        register_rest_route("alpharecall/v1", "/tools/escalations", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "delete_all_escalations"],
        ]);

        register_rest_route("alpharecall/v1", "/product-sync", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "trigger_product_sync"],
        ]);

        register_rest_route("alpharecall/v1", "/product-sync-status", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "get_product_sync_status"],
        ]);

        register_rest_route("alpharecall/v1", "/upgrade-request", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "upgrade_request"],
        ]);

        register_rest_route("alpharecall/v1", "/quota", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "quota"],
        ]);

        // Billing routes (Polar.sh integration)
        register_rest_route("alpharecall/v1", "/billing/checkout-status", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_checkout_status"],
        ]);
        register_rest_route("alpharecall/v1", "/billing/checkout", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_checkout"],
        ]);
        // The e-mail code a first plan needs before its checkout (app/purchase_approval.py).
        register_rest_route("alpharecall/v1", "/billing/purchase-code", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_purchase_code"],
        ]);
        register_rest_route("alpharecall/v1", "/billing/purchase-code/verify", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_purchase_code_verify"],
        ]);

        register_rest_route("alpharecall/v1", "/billing/plans", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_plans"],
        ]);

        register_rest_route("alpharecall/v1", "/billing/portal", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_portal"],
        ]);

        register_rest_route("alpharecall/v1", "/billing/cancel", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_cancel"],
        ]);

        register_rest_route("alpharecall/v1", "/billing/subscription", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_subscription"],
        ]);

        register_rest_route("alpharecall/v1", "/billing/change-plan", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_change_plan"],
        ]);

        register_rest_route("alpharecall/v1", "/billing/reactivate", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_reactivate"],
        ]);

        register_rest_route("alpharecall/v1", "/billing/orders", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "billing_orders"],
        ]);

        register_rest_route("alpharecall/v1", "/license/refresh", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "license_refresh"],
        ]);

        // Visitor registration (public, signature-verified)
        register_rest_route("alpharecall/v1", "/visitor-register", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "visitor_register"],
        ]);
        register_rest_route("alpharecall/v1", "/visitor-consent-decision", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "visitor_consent_decision"],
        ]);
        // Thumbs up/down on an answer of the visitor's own chat (the API checks ownership).
        register_rest_route("alpharecall/v1", "/chat-messages/(?P<id>\\d+)/rating", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "rate_chat_message"],
        ]);

        register_rest_route("alpharecall/v1", "/visitor-feedback", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "submit_visitor_feedback"],
        ]);
        // The visitor sends or cancels the contact/quote/call-back draft the assistant prepared.
        register_rest_route("alpharecall/v1", "/visitor-request-draft", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "visitor_request_draft"],
        ]);

        // The hand-off card: an e-mail, then optional details, from a visitor waiting for a person.
        register_rest_route("alpharecall/v1", "/visitor-handoff-contact", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "visitor_handoff_contact"],
        ]);
        // The satisfaction question after a resolved case: the visitor's vote and comment (0.7.0).
        register_rest_route("alpharecall/v1", "/visitor-csat", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "visitor_csat"],
        ]);
        // Tells the operator a waiting chat was closed or replaced by a new one.
        register_rest_route("alpharecall/v1", "/visitor-presence", [
            "methods" => "POST",
            "permission_callback" => [$this, "verify_public_request"],
            "callback" => [$this, "visitor_presence"],
        ]);

        // Visitor management (support agents)
        register_rest_route("alpharecall/v1", "/visitors", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_support"],
            "callback" => [$this, "list_visitors"],
        ]);

        // WP roles list (admin only; the widget's per-role visibility rules)
        register_rest_route("alpharecall/v1", "/wp-roles", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "list_wp_roles"],
        ]);

        // Team di supporto: who holds the "Supporto AlphaRecall" role (admin only).
        // These grant and revoke that one role and nothing else (AlphaRecall_Support_Role).
        // Any plan (WordPress.org guideline 5): the API, not the plugin, refuses
        // a member's Messaggi and Richieste calls below Business, with a 403
        // support_team_plan_required that relay_forbidden() passes on.
        register_rest_route("alpharecall/v1", "/support-team", [
            [
                "methods" => "GET",
                "permission_callback" => [$this, "require_admin"],
                "callback" => [$this, "list_support_team"],
            ],
            [
                "methods" => "POST",
                "permission_callback" => [$this, "require_admin"],
                "callback" => [$this, "add_support_team_member"],
            ],
        ]);
        register_rest_route("alpharecall/v1", "/support-team/search", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "search_support_team_candidates"],
        ]);
        register_rest_route("alpharecall/v1", "/support-team/invite", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "invite_support_team_member"],
        ]);
        register_rest_route("alpharecall/v1", "/support-team/(?P<id>\\d+)", [
            "methods" => "DELETE",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "remove_support_team_member"],
        ]);

        // Current user's support profile (support agents)
        register_rest_route("alpharecall/v1", "/me/support-profile", [
            [
                "methods" => "GET",
                "permission_callback" => [$this, "require_support"],
                "callback" => [$this, "get_my_support_profile"],
            ],
            [
                "methods" => "POST",
                "permission_callback" => [$this, "require_support"],
                "callback" => [$this, "create_my_support_profile"],
            ],
        ]);

        // WP users list (admin only)
        register_rest_route("alpharecall/v1", "/wp-users", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_wp_admin"],
            "callback" => [$this, "list_wp_users"],
        ]);

        // Support profile user assignment (admin only)
        register_rest_route("alpharecall/v1", "/support-profiles/(?P<id>\\d+)/assign", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "assign_profile"],
        ]);

        // The help chat with AlphaRecall is the site owner's (plan, billing, site
        // state, attachments): administrators only, never the Team di supporto (S076).
        register_rest_route("alpharecall/v1", "/support-chat/threads", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "list_support_threads"],
        ]);
        register_rest_route("alpharecall/v1", "/support-chat/threads/(?P<id>\\d+)/messages", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "list_support_thread_messages"],
        ]);
        register_rest_route("alpharecall/v1", "/support-chat/state", [
            "methods" => "GET",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "support_chat_state"],
        ]);
        register_rest_route("alpharecall/v1", "/support-chat/threads/(?P<id>\\d+)/close", [
            "methods" => "POST",
            "permission_callback" => [$this, "require_admin"],
            "callback" => [$this, "close_support_thread"],
        ]);

        // WooCommerce coupon validation (called by backend coupon_check tool, rate-limited)
        register_rest_route("alpharecall/v1", "/wc/validate-coupon", [
            "methods" => "GET", "permission_callback" => [$this, "verify_coupon_request"], "callback" => [$this, "wc_validate_coupon"],
        ]);

        // Contact Submissions (read + status update)
        register_rest_route("alpharecall/v1", "/contact-submissions", [
            "methods" => "GET", "permission_callback" => [$this, "require_support"], "callback" => [$this, "list_contact_submissions"],
        ]);
        register_rest_route("alpharecall/v1", "/contact-submissions/(?P<id>\\d+)", [
            "methods" => "PATCH", "permission_callback" => [$this, "require_support"], "callback" => [$this, "update_contact_submission"],
        ]);
        register_rest_route("alpharecall/v1", "/contact-submissions/(?P<id>\\d+)", [
            "methods" => "DELETE", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "delete_contact_submission"],
        ]);
        register_rest_route("alpharecall/v1", "/contact-submissions", [
            "methods" => "DELETE", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "delete_all_contact_submissions"],
        ]);

        // Per-user UI preferences, stored in WP user meta so the
        // choice follows the user across browsers and machines.
        register_rest_route("alpharecall/v1", "/ui-prefs", [
            ["methods" => "GET", "permission_callback" => [$this, "require_support"], "callback" => [$this, "get_ui_prefs"]],
            ["methods" => "POST", "permission_callback" => [$this, "require_support"], "callback" => [$this, "save_ui_prefs"]],
        ]);

        // Feedback (read + status update)
        register_rest_route("alpharecall/v1", "/feedback", [
            "methods" => "GET", "permission_callback" => [$this, "require_support"], "callback" => [$this, "list_feedback"],
        ]);
        register_rest_route("alpharecall/v1", "/feedback/(?P<id>\\d+)", [
            "methods" => "PATCH", "permission_callback" => [$this, "require_support"], "callback" => [$this, "update_feedback"],
        ]);
        register_rest_route("alpharecall/v1", "/feedback/(?P<id>\\d+)", [
            "methods" => "DELETE", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "delete_feedback"],
        ]);
        register_rest_route("alpharecall/v1", "/feedback", [
            "methods" => "DELETE", "permission_callback" => [$this, "require_admin"], "callback" => [$this, "delete_all_feedback"],
        ]);

    }

    public function require_wp_admin(): bool
    {
        return current_user_can("manage_options");
    }

    public function require_admin(): bool
    {
        return current_user_can("manage_options") || current_user_can("alpharecall_admin");
    }

    public function get_ui_prefs(): WP_REST_Response
    {
        $theme = AlphaRecall_Settings::get_user_theme();
        $response = new WP_REST_Response([
            "theme" => $theme !== "" ? $theme : null,
            "notifications" => AlphaRecall_Settings::get_notification_preferences(),
        ]);
        $response->header("Cache-Control", "private, no-store");
        return $response;
    }

    public function save_ui_prefs(WP_REST_Request $request): WP_REST_Response
    {
        $payload = self::json_body($request);
        if (!array_key_exists("theme", $payload) && !array_key_exists("notifications", $payload)) {
            return new WP_REST_Response(["error" => "No UI preferences supplied."], 400);
        }
        if (array_key_exists("theme", $payload) && !in_array($payload["theme"], ["light", "dark"], true)) {
            return new WP_REST_Response(["error" => "Invalid theme."], 400);
        }
        if (array_key_exists("notifications", $payload)) {
            if (!is_array($payload["notifications"])) {
                return new WP_REST_Response(["error" => "Invalid notification preferences."], 400);
            }
            foreach ($payload["notifications"] as $type => $enabled) {
                if (!in_array($type, AlphaRecall_Settings::NOTIFICATION_TYPES, true) || !is_bool($enabled)) {
                    return new WP_REST_Response(["error" => "Invalid notification preference."], 400);
                }
            }
        }
        // Validate the complete patch before changing either preference group.
        if (array_key_exists("theme", $payload)) {
            AlphaRecall_Settings::save_user_theme($payload["theme"]);
        }
        if (array_key_exists("notifications", $payload)) {
            AlphaRecall_Settings::save_notification_preferences($payload["notifications"]);
        }
        return $this->get_ui_prefs();
    }

    /**
     * Messaggi and Richieste: administrators and the Team di supporto role.
     * A member's calls are marked for the API, which refuses them on a plan
     * without the Team di supporto (the plugin does not check the plan).
     */
    public function require_support(): bool
    {
        if (current_user_can("manage_options") || current_user_can("alpharecall_admin")) {
            return true;
        }
        if (current_user_can("alpharecall_support")) {
            AlphaRecall_Client::mark_support_team_scope();
            return true;
        }
        return false;
    }

    /**
     * Verify coupon validation requests: check tenant key header + basic rate limiting.
     * Prevents public enumeration of coupon codes.
     */
    public function verify_coupon_request(WP_REST_Request $request): bool
    {
        $key = $request->get_header("x-tenant-key");
        if (empty($key)) {
            return false;
        }
        $stored_key = AlphaRecall_Client::get_instance()->get_tenant_key();
        if (empty($stored_key) || !hash_equals($stored_key, $key)) {
            return false;
        }
        // Basic rate limit: 10 coupon checks per minute per IP
        $ip = sanitize_text_field(wp_unslash((string) ($_SERVER["REMOTE_ADDR"] ?? "unknown")));
        $transient_key = "alpharecall_coupon_rl_" . md5($ip);
        return $this->rate_limit_check($transient_key, 10, 60);
    }

    /** Order lookups a minute through the store's bridge: one shopper, and all of them together. */
    private const ORDER_LOOKUPS_PER_SHOPPER = 10;
    private const ORDER_LOOKUPS_PER_SITE = 120;

    /** Verify backend-only WooCommerce tool requests without exposing public order data. */
    public function verify_woocommerce_tool_request(WP_REST_Request $request): bool
    {
        $key = $request->get_header("x-tenant-key");
        $stored_key = AlphaRecall_Client::get_instance()->get_tenant_key();
        if (!$key || !$stored_key || !hash_equals($stored_key, $key)) {
            return false;
        }
        $ip = sanitize_text_field(wp_unslash((string) ($_SERVER["REMOTE_ADDR"] ?? "unknown")));
        $route = (string) $request->get_route();
        if (!str_ends_with($route, "/order-lookup") && !str_ends_with($route, "/customer-orders")) {
            return $this->rate_limit_check("alpharecall_woo_cart_rl_" . md5($ip), 60, 60);
        }
        // Order lookups: every call comes from the API's one address, so the allowance
        // is per shopper. The API names the visitor (or the conversation) of the chat
        // request; the value is trusted because the call carries the tenant key. A call
        // without it shares one allowance. A ceiling for the whole site stays, and it
        // is the site's, not one per calling address: whoever holds the key gets no
        // fresh 120 a minute from each address or requester they rotate through.
        $requester = (string) ($request->get_header("x-alpharecall-requester") ?? "");
        if (preg_match('/^[vc][0-9]{1,12}$/', $requester) !== 1) {
            $requester = "none";
        }
        return $this->rate_limit_check("alpharecall_woo_order_rl_" . md5($ip . "|" . $requester), self::ORDER_LOOKUPS_PER_SHOPPER, 60)
            && $this->rate_limit_check("alpharecall_woo_order_site_rl", self::ORDER_LOOKUPS_PER_SITE, 60);
    }

    public function health(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        return new WP_REST_Response([
            "connected" => !empty($options["api_base_url"]) && !empty($options["tenant_id"]),
        ]);
    }

    public function get_settings(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        return new WP_REST_Response([
            "tenant_domain" => $options["tenant_domain"],
            "tenant_id" => $options["tenant_id"],
            "tenant_status" => $options["tenant_status"],
            "onboarding_step" => (int) $options["onboarding_step"],
            "onboarding_completed" => (bool) $options["onboarding_completed"],
            "first_steps" => AlphaRecall_Settings::first_steps($options),
            "exclude_page_ids" => $options["exclude_page_ids"],
            "business_profile" => $options["business_profile"],
            "tenant_settings" => $options["tenant_settings"] ?? [],
            "chat_config" => $options["chat_config"],
            "integrations" => AlphaRecall_Settings::sanitize_integrations($options["integrations"] ?? []),
        ]);
    }

    private function sanitize_color_or_gradient(string $value, string $fallback): string
    {
        // One allow-list for the REST save and the option sanitizer (audit #106).
        return AlphaRecall_Settings::color_or_gradient($value, $fallback);
    }

    public function update_settings(WP_REST_Request $request): WP_REST_Response
    {
        $current = AlphaRecall_Settings::get_options();
        $payload = self::json_body($request);
        $next = $current;
        if (isset($payload["tenant_domain"])) {
            $next["tenant_domain"] = sanitize_text_field((string) $payload["tenant_domain"]);
        }
        if (isset($payload["onboarding_step"])) {
            $next["onboarding_step"] = max(1, (int) $payload["onboarding_step"]);
        }
        if (isset($payload["onboarding_completed"])) {
            $next["onboarding_completed"] = (bool) $payload["onboarding_completed"];
        }
        if (isset($payload["first_steps"])) {
            $next["first_steps"] = AlphaRecall_Settings::merge_first_steps(
                AlphaRecall_Settings::first_steps($current),
                $payload["first_steps"],
                time()
            );
        }
        if (isset($payload["tenant_settings"])) {
            $next["tenant_settings"] = $this->sanitize_tenant_settings(
                (array) $payload["tenant_settings"],
                (array) ($current["tenant_settings"] ?? [])
            );
        }
        if (isset($payload["integrations"])) {
            $next["integrations"] = AlphaRecall_Settings::sanitize_integrations($payload["integrations"]);
        }
        if (isset($payload["exclude_page_ids"])) {
            $next["exclude_page_ids"] = array_map("intval", (array) $payload["exclude_page_ids"]);
        }
        if (isset($payload["business_profile"])) {
            $profile = (array) $payload["business_profile"];
            $next["business_profile"] = [
                "name" => sanitize_text_field((string) ($profile["name"] ?? "")),
                "description" => sanitize_textarea_field((string) ($profile["description"] ?? "")),
                "tone" => sanitize_text_field((string) ($profile["tone"] ?? "")),
                "policies" => sanitize_textarea_field((string) ($profile["policies"] ?? "")),
                "faqs" => sanitize_textarea_field((string) ($profile["faqs"] ?? "")),
                "contact" => sanitize_text_field((string) ($profile["contact"] ?? "")),
            ];
        }
        // tool_preferences had no reader (audit #103/#170; the per-tool switch is
        // tenant_settings.enabled_tools): a copy stored by an older version goes.
        unset($next["tool_preferences"]);
        if (isset($payload["chat_config"])) {
            $chat = (array) $payload["chat_config"];
            $current_chat = (array) ($current["chat_config"] ?? []);
            // In range, and a non-number ("" from an emptied field) keeps the saved value instead of 0.
            $radius = AlphaRecall_Settings::widget_number("radius", $chat, $current_chat);
            $button_radius = AlphaRecall_Settings::widget_number("buttonRadius", $chat, $current_chat);
            $panel_height = AlphaRecall_Settings::widget_number("panelHeight", $chat, $current_chat);
            $panel_width = AlphaRecall_Settings::widget_number("panelWidth", $chat, $current_chat);
            $font_scale = AlphaRecall_Settings::widget_number("fontScale", $chat, $current_chat);
            $theme_raw = $chat["theme"] ?? ($current_chat["theme"] ?? "system");
            $theme = in_array($theme_raw, ["dark", "light", "system"], true)
                ? $theme_raw
                : "system";
            $primary = $this->sanitize_color_or_gradient(
                (string) ($chat["primaryColor"] ?? $current_chat["primaryColor"] ?? "#1877f2"),
                "#1877f2"
            );
            $accent = $this->sanitize_color_or_gradient(
                (string) ($chat["accentColor"] ?? $current_chat["accentColor"] ?? $primary),
                $primary
            );
            $button = $this->sanitize_color_or_gradient(
                (string) ($chat["buttonColor"] ?? $current_chat["buttonColor"] ?? $primary),
                $primary
            );
            $title = $this->sanitize_color_or_gradient(
                (string) ($chat["titleColor"] ?? $current_chat["titleColor"] ?? "#ffffff"),
                "#ffffff"
            );
            $starter_raw = $chat["starterQuestions"]
                ?? $chat["starter_questions"]
                ?? $current_chat["starterQuestions"]
                ?? $current_chat["starter_questions"]
                ?? [];
            $starter_questions = [];
            if (is_array($starter_raw)) {
                foreach ($starter_raw as $item) {
                    if (!is_scalar($item)) {
                        continue;
                    }
                    $question = sanitize_text_field((string) $item);
                    $question = trim($question);
                    if ($question === "") {
                        continue;
                    }
                    $starter_questions[] = $question;
                    if (count($starter_questions) >= 6) {
                        break;
                    }
                }
            }
            $next["chat_config"] = [
                ...AlphaRecall_Settings::sanitize_widget_appearance($chat, $current_chat),
                ...AlphaRecall_Settings::sanitize_widget_visibility($chat, $current_chat),
                ...AlphaRecall_Shop_Nudge::sanitize($chat, $current_chat),
                "enabled" => array_key_exists("enabled", $chat)
                    ? !empty($chat["enabled"])
                    : !empty($current_chat["enabled"]),
                "position" => in_array(($chat["position"] ?? ($current_chat["position"] ?? "right")), ["left", "right"], true)
                    ? ($chat["position"] ?? $current_chat["position"])
                    : "right",
                "primaryColor" => $primary,
                "accentColor" => $accent,
                "buttonColor" => $button,
                "titleColor" => $title,
                "launcherLabel" => AlphaRecall_Settings::cap_edited_text(sanitize_text_field((string) ($chat["launcherLabel"] ?? $current_chat["launcherLabel"] ?? "Chiedici")), $current_chat["launcherLabel"] ?? null, AlphaRecall_Settings::LAUNCHER_LABEL_MAX),
                "headerTitle" => AlphaRecall_Settings::cap_edited_text(sanitize_text_field((string) ($chat["headerTitle"] ?? $current_chat["headerTitle"] ?? "AlphaRecall")), $current_chat["headerTitle"] ?? null, AlphaRecall_Settings::HEADER_TITLE_MAX),
                "widgetTitle" => AlphaRecall_Settings::cap_edited_text(sanitize_text_field((string) ($chat["widgetTitle"] ?? $current_chat["widgetTitle"] ?? "Come possiamo aiutarti?")), $current_chat["widgetTitle"] ?? null, AlphaRecall_Settings::WIDGET_TITLE_MAX),
                "welcomeIntro" => AlphaRecall_Settings::welcome_intro(array_key_exists("welcomeIntro", $chat) ? $chat["welcomeIntro"] : ($current_chat["welcomeIntro"] ?? null)),
                "logoUrl" => esc_url_raw((string) ($chat["logoUrl"] ?? $current_chat["logoUrl"] ?? "")),
                "logoUrlDark" => AlphaRecall_Settings::image_url($chat["logoUrlDark"] ?? $current_chat["logoUrlDark"] ?? ""),
                "launcherIconUrl" => esc_url_raw((string) ($chat["launcherIconUrl"] ?? $current_chat["launcherIconUrl"] ?? "")),
                "welcomeMessage" => AlphaRecall_Settings::cap_edited_text(sanitize_textarea_field((string) ($chat["welcomeMessage"] ?? $current_chat["welcomeMessage"] ?? "")), $current_chat["welcomeMessage"] ?? null, AlphaRecall_Settings::WELCOME_MESSAGE_MAX),
                "radius" => $radius,
                "buttonRadius" => $button_radius,
                "panelHeight" => $panel_height,
                "panelWidth" => $panel_width,
                "fontScale" => $font_scale,
                "theme" => $theme,
                "marginX" => AlphaRecall_Settings::widget_number("marginX", $chat, $current_chat),
                "marginY" => AlphaRecall_Settings::widget_number("marginY", $chat, $current_chat),
                "starterQuestions" => $starter_questions,
                "starter_questions" => $starter_questions,
                "launcherStyle" => in_array(($chat["launcherStyle"] ?? ($current_chat["launcherStyle"] ?? "peek")), AlphaRecall_Settings::LAUNCHER_STYLES, true)
                    ? ($chat["launcherStyle"] ?? $current_chat["launcherStyle"] ?? "peek")
                    : "peek",
                "widgetStyle" => in_array(($chat["widgetStyle"] ?? ($current_chat["widgetStyle"] ?? "sidepanel")), ["sidepanel", "popup"], true)
                    ? ($chat["widgetStyle"] ?? $current_chat["widgetStyle"])
                    : "sidepanel",
                "launcher_animation" => in_array(($chat["launcher_animation"] ?? ($current_chat["launcher_animation"] ?? "pulse")), ["none", "pulse", "bounce", "wiggle", "breathe", "rubberBand"], true)
                    ? ($chat["launcher_animation"] ?? $current_chat["launcher_animation"])
                    : "pulse",
                "auto_open_delay" => AlphaRecall_Settings::widget_number("auto_open_delay", $chat, $current_chat),
                "auto_open_greeting" => mb_substr(
                    sanitize_text_field((string) ($chat["auto_open_greeting"] ?? $current_chat["auto_open_greeting"] ?? "")),
                    0,
                    200
                ),
                "attention_sound" => in_array(($chat["attention_sound"] ?? ($current_chat["attention_sound"] ?? "none")), ["none", "chime", "pop", "ding", "bubble", "gentle"], true)
                    ? ($chat["attention_sound"] ?? $current_chat["attention_sound"])
                    : "none",
            ];
        }
        // update_option() runs the registered settings sanitizer. Do not pass
        // decrypted credentials through an unrelated partial settings save;
        // the sanitizer preserves the existing encrypted values when these
        // keys are absent.
        unset($next["tenant_key"], $next["auto_create_secret"], $next["chat_config"]["defaultAvatarUrl"]);
        update_option("alpharecall_settings", $next);
        return $this->get_settings($request);
    }

    public function bootstrap_website(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        if (empty($options["api_base_url"])) {
            return new WP_REST_Response(["status" => "pending", "error" => "API base URL is not configured."], 202);
        }
        $domain = AlphaRecall_Settings::tenant_site($options);
        if (!$domain) {
            return new WP_REST_Response(["error" => "Website domain missing."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $response = $client->fetch_tenant_key($domain);
        if (is_wp_error($response)) {
            AlphaRecall_Settings::record_bootstrap_error($options, $response);
            return new WP_REST_Response(
                [
                    "status" => "pending",
                    "error" => $response->get_error_message(),
                    "error_code" => AlphaRecall_Settings::bootstrap_error_code($response),
                ],
                202
            );
        }
        // Shared with AlphaRecall_Settings::maybe_bootstrap(): clears pending_bootstrap,
        // applies branding, syncs the prompt and starts the content sync queued
        // during onboarding. Doing this inline here is what previously stranded
        // pending_ingestion.
        $options = AlphaRecall_Settings::finalize_bootstrap($options, $response, $domain);
        return new WP_REST_Response([
            "tenant_id" => $options["tenant_id"],
            "tenant_status" => $options["tenant_status"],
            "tenant_domain" => $options["tenant_domain"],
        ]);
    }

    public function dashboard(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        // Chat summaries include personal favorites/read state.
        $cache_key = "alpharecall_dashboard_" . $tenant_id . "_" . get_current_user_id();
        $cached = get_transient($cache_key);
        if (is_array($cached)) {
            return new WP_REST_Response($cached);
        }
        $client = AlphaRecall_Client::get_instance();
        // Who is waiting and whether the site was read: an empty stand-in would say
        // "nobody" and "never", so a failed read is the answer (the dashboard keeps
        // what it had and offers the retry), before the other calls are made.
        // 200 threads, as the inbox list: Oggi's "waiting for a person" rows read
        // these instead of a /chat-threads request of their own.
        // spam=none, as the inbox: what the spam shield set aside is no conversation of the site's.
        $chat_threads = $client->list_chat_threads($tenant_id, 200, 0, false, false, ["spam" => "none"]);
        $ingestions = is_wp_error($chat_threads) ? [] : $client->list_ingestions($tenant_id, 10);
        foreach ([$chat_threads, $ingestions] as $essential) {
            if (is_wp_error($essential)) {
                return new WP_REST_Response(["error" => $essential->get_error_message()], $this->upstream_status($essential));
            }
        }
        $domain = (string) ($options["tenant_domain"] ?? "");
        $tenant_info = $domain ? $client->get_current_tenant($domain) : [];
        $quota = $client->quota_check($tenant_id);
        // Chat threads are the conversations a visitor actually had; this legacy page of
        // inference turns is only shown by a site that has no thread.
        $conversations = empty($chat_threads["items"]) ? $client->list_conversations($tenant_id, 20) : [];
        $analytics = $client->tenant_analytics($tenant_id, 300);
        $failed = array_keys(array_filter([
            "tenant" => $tenant_info,
            "quota" => $quota,
            "conversations" => $conversations,
            "analytics" => $analytics,
        ], "is_wp_error"));
        $payload = [
            "tenant" => is_wp_error($tenant_info) ? [] : $tenant_info,
            "quota" => is_wp_error($quota) ? [] : $quota,
            "conversations" => is_wp_error($conversations) ? [] : $conversations,
            "chat_threads" => $chat_threads,
            "ingestions" => $ingestions,
            "analytics" => is_wp_error($analytics) ? [] : $analytics,
            "content_counts" => self::content_counts($options),
            "commerce" => $this->build_commerce_summary(),
        ];
        if ($failed) {
            // Named, and not kept: the next load asks again.
            $payload["failed"] = $failed;
        } else {
            set_transient($cache_key, $payload, 15);
        }
        return new WP_REST_Response($payload);
    }

    /** Published pages and posts the content sync reads. */
    private static function content_counts(array $options): array
    {
        $page_counts = wp_count_posts("page");
        $post_counts = wp_count_posts("post");
        // The pages the sync leaves out on purpose (the owner's exclusions, the
        // WooCommerce cart/checkout/account/shop pages) are not "pages Sofia
        // does not know yet".
        $excluded_pages = count(AlphaRecall_Content_Sync::excluded_page_ids($options));
        return [
            "pages" => max(0, (int) ($page_counts->publish ?? 0) - $excluded_pages),
            "posts" => (int) ($post_counts->publish ?? 0),
        ];
    }

    /** Measured totals of the last 7, 30 or 90 days against the period before, with the daily series. */
    public function performance_report(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $days = (int) ($request->get_param("days") ?? 30);
        $result = AlphaRecall_Client::get_instance()->performance_report($tenant_id, $days);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** Visitor questions the assistant could not answer, grouped by question. */
    public function knowledge_gaps(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->knowledge_gaps(
            $tenant_id,
            (int) ($request->get_param("days") ?? 30),
            sanitize_key((string) ($request->get_param("status") ?? "open")),
            (int) ($request->get_param("limit") ?? 50)
        );
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** Dismiss, resolve (optionally with the FAQ written for it) or reopen knowledge gap groups. */
    public function update_knowledge_gaps(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $body = $request->get_json_params();
        $body = AlphaRecall_Sanitize::json_array(is_array($body) ? $body : $request->get_params());
        $keys = is_array($body["keys"] ?? null) ? array_values(array_map("strval", $body["keys"])) : [];
        $status = (string) ($body["status"] ?? "");
        if (!$keys || !in_array($status, ["open", "dismissed", "resolved"], true)) {
            return new WP_REST_Response(["error" => "Richiesta non valida."], 400);
        }
        $payload = ["keys" => $keys, "status" => $status];
        if (isset($body["helpdesk_entry_id"]) && $body["helpdesk_entry_id"] !== null && $body["helpdesk_entry_id"] !== "") {
            $payload["helpdesk_entry_id"] = (int) $body["helpdesk_entry_id"];
        }
        $result = AlphaRecall_Client::get_instance()->update_knowledge_gaps($tenant_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** The questions visitors asked most in the last 7, 30 or 90 days. */
    public function top_questions(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->top_questions($tenant_id, (int) ($request->get_param("days") ?? 7));
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /**
     * The dashboard's REST routes, for the admin-ajax fallback (ajax_admin(),
     * used where /wp-json is blocked): method, route pattern, callback and
     * permission callback exactly as register_routes() registers them, so a
     * route and who may call it are the same both ways
     * (tests/php/ajax_admin_routes.php compares the two). Left out:
     * /knowledge-upload-pdf, whose file the JSON-only ajax body cannot carry.
     */
    private const AJAX_ROUTES = [
        ["GET", "/settings", "get_settings", "require_admin"],
        ["POST", "/settings", "update_settings", "require_admin"],
        ["POST", "/bootstrap", "bootstrap_website", "require_admin"],
        ["GET", "/dashboard", "dashboard", "require_admin"],
        ["GET", "/shop-cart/stats", "shop_cart_stats", "require_support"],
        ["GET", "/performance-report", "performance_report", "require_admin"],
        ["GET", "/knowledge-gaps", "knowledge_gaps", "require_admin"],
        ["POST", "/knowledge-gaps/status", "update_knowledge_gaps", "require_admin"],
        ["GET", "/top-questions", "top_questions", "require_admin"],
        ["POST", "/ingestion", "run_ingestion", "require_admin"],
        ["GET", "/ingestion", "list_ingestions", "require_admin"],
        ["GET", "/documents", "list_documents", "require_admin"],
        ["DELETE", "/documents/(?P<source_id>[^/]+)", "delete_document", "require_admin"],
        ["GET", "/knowledge/stats", "knowledge_stats", "require_admin"],
        ["POST", "/knowledge-upload", "upload_knowledge", "require_admin"],
        ["POST", "/business-profile", "save_business_profile", "require_admin"],
        ["GET", "/tenant-settings", "get_tenant_settings", "require_admin"],
        ["POST", "/tenant-settings", "update_tenant_settings", "require_admin"],
        ["GET", "/integrations/google-calendar", "get_google_calendar_integration", "require_admin"],
        ["PUT", "/integrations/google-calendar", "update_google_calendar_integration", "require_admin"],
        ["DELETE", "/integrations/google-calendar", "delete_google_calendar_integration", "require_admin"],
        ["POST", "/integrations/google-calendar/oauth/start", "start_google_calendar_oauth", "require_admin"],
        ["POST", "/integrations/google-calendar/test", "test_google_calendar_integration", "require_admin"],
        ["GET", "/integrations/google-calendar/metadata", "get_google_calendar_metadata", "require_admin"],
        ["POST", "/integrations/google-calendar/sync", "sync_google_calendar_integration", "require_admin"],
        ["GET", "/integrations/woocommerce", "get_woocommerce_integration", "require_admin"],
        ["PUT", "/integrations/woocommerce", "update_woocommerce_integration", "require_admin"],
        ["DELETE", "/integrations/woocommerce", "delete_woocommerce_integration", "require_admin"],
        ["POST", "/integrations/woocommerce/test", "test_woocommerce_integration", "require_admin"],
        ["POST", "/integrations/woocommerce/sync", "sync_woocommerce_integration", "require_admin"],
        ["GET", "/integrations/woocommerce/sync-status", "woocommerce_sync_status", "require_admin"],
        ["GET", "/integrations/calendly", "get_calendly_integration", "require_admin"],
        ["PUT", "/integrations/calendly", "update_calendly_integration", "require_admin"],
        ["DELETE", "/integrations/calendly", "delete_calendly_integration", "require_admin"],
        ["POST", "/integrations/calendly/oauth/start", "start_calendly_oauth", "require_admin"],
        ["GET", "/integrations/calendly/event-types", "get_calendly_event_types", "require_admin"],
        ["POST", "/integrations/calendly/test", "test_calendly_integration", "require_admin"],
        ["GET", "/integrations/zendesk", "get_zendesk_integration", "require_admin"],
        ["PUT", "/integrations/zendesk", "update_zendesk_integration", "require_admin"],
        ["DELETE", "/integrations/zendesk", "delete_zendesk_integration", "require_admin"],
        ["POST", "/integrations/zendesk/oauth/start", "start_zendesk_oauth", "require_admin"],
        ["POST", "/integrations/zendesk/test", "test_zendesk_integration", "require_admin"],
        ["GET", "/staff-alerts", "get_staff_alerts", "require_admin"],
        ["GET", "/staff-alerts/deliveries", "list_staff_alert_deliveries", "require_admin"],
        ["POST", "/staff-alerts/telegram/connect", "start_staff_alert_telegram", "require_admin"],
        ["POST", "/staff-alerts/slack/connect", "start_staff_alert_slack", "require_admin"],
        ["GET", "/staff-alerts/slack/channels", "list_staff_alert_slack_channels", "require_admin"],
        ["PUT", "/staff-alerts/(?P<channel>telegram|slack)", "update_staff_alert_channel", "require_admin"],
        ["DELETE", "/staff-alerts/(?P<channel>telegram|slack)", "delete_staff_alert_channel", "require_admin"],
        ["POST", "/staff-alerts/(?P<channel>telegram|slack)/test", "test_staff_alert_channel", "require_admin"],
        ["POST", "/weekly-report/test", "send_weekly_report_test", "require_admin"],
        ["PATCH", "/tenant-retention", "update_tenant_retention", "require_admin"],
        ["POST", "/helpdesk/reorder", "reorder_helpdesk", "require_admin"],
        ["POST", "/helpdesk/generate", "generate_helpdesk", "require_admin"],
        ["POST", "/helpdesk/import", "import_helpdesk", "require_admin"],
        ["GET", "/branding/detect", "detect_branding", "require_admin"],
        ["POST", "/persona/generate", "generate_persona", "require_admin"],
        ["GET", "/helpdesk", "list_helpdesk", "require_admin"],
        ["POST", "/helpdesk", "create_helpdesk", "require_admin"],
        ["POST", "/helpdesk/(?P<id>\\d+)", "update_helpdesk", "require_admin"],
        ["PUT", "/helpdesk/(?P<id>\\d+)", "update_helpdesk", "require_admin"],
        ["DELETE", "/helpdesk/(?P<id>\\d+)", "delete_helpdesk", "require_admin"],
        ["GET", "/helpdesk/categories", "list_helpdesk_categories", "require_admin"],
        ["POST", "/helpdesk/categories", "create_helpdesk_category", "require_admin"],
        ["POST", "/helpdesk/categories/(?P<id>\\d+)", "update_helpdesk_category", "require_admin"],
        ["PUT", "/helpdesk/categories/(?P<id>\\d+)", "update_helpdesk_category", "require_admin"],
        ["DELETE", "/helpdesk/categories/(?P<id>\\d+)", "delete_helpdesk_category", "require_admin"],
        ["GET", "/support-profiles", "list_support_profiles", "require_support"],
        ["GET", "/support-profiles/limit", "support_profiles_limit", "require_admin"],
        ["POST", "/support-profiles", "create_support_profile", "require_admin"],
        ["POST", "/support-profiles/(?P<id>\\d+)", "update_support_profile", "require_admin"],
        ["PUT", "/support-profiles/(?P<id>\\d+)", "update_support_profile", "require_admin"],
        ["DELETE", "/support-profiles/(?P<id>\\d+)", "delete_support_profile", "require_admin"],
        ["GET", "/team/members", "team_list_members", "require_admin"],
        ["DELETE", "/team/members/(?P<id>\\d+)", "team_delete_member", "require_wp_admin"],
        ["GET", "/chat-threads", "list_chat_threads", "require_support"],
        ["GET", "/people", "list_people", "require_support"],
        ["GET", "/people/(?P<person>[vt][0-9]{1,10})", "get_person", "require_support"],
        ["GET", "/chat-threads/counts", "chat_thread_counts", "require_support"],
        ["GET", "/notifications/summary", "notifications_summary", "require_support"],
        ["POST", "/chat-threads/read", "read_chat_threads", "require_support"],
        ["POST", "/chat-threads/bulk", "bulk_chat_threads", "require_support"],
        ["POST", "/requests/bulk-status", "bulk_request_status", "require_support"],
        ["POST", "/requests/bulk-delete", "bulk_request_delete", "require_admin"],
        ["POST", "/visitors/bulk", "bulk_visitors", "require_support"],
        ["POST", "/gdpr/visitors/bulk-erase", "gdpr_bulk_erase_visitors", "require_wp_admin"],
        ["POST", "/documents/bulk-delete", "bulk_delete_documents", "require_admin"],
        ["POST", "/helpdesk/bulk", "bulk_helpdesk", "require_admin"],
        ["GET", "/chat-threads/(?P<id>\\d+)", "get_chat_thread", "require_support"],
        ["PUT", "/chat-threads/(?P<id>\\d+)/favorite", "favorite_chat_thread", "require_support"],
        ["POST", "/chat-threads/(?P<id>\\d+)/read", "read_chat_thread", "require_support"],
        ["POST", "/chat-threads/(?P<id>\\d+)/spam", "label_chat_thread_spam", "require_support"],
        ["POST", "/chat-threads/(?P<id>\\d+)/messages", "create_chat_thread_message", "require_support"],
        ["POST", "/chat-threads/(?P<id>\\d+)/generate-title", "generate_chat_thread_title", "require_support"],
        ["GET", "/gdpr/visitors/by-id/(?P<id>\\d+)/export", "gdpr_export_visitor_by_id", "require_wp_admin"],
        ["POST", "/gdpr/visitors/by-id/(?P<id>\\d+)/erase", "gdpr_erase_visitor_by_id", "require_wp_admin"],
        ["PATCH", "/gdpr/visitors/by-id/(?P<id>\\d+)/rectify", "gdpr_rectify_visitor_by_id", "require_wp_admin"],
        ["PATCH", "/chat-threads/(?P<id>\\d+)", "update_chat_thread", "require_support"],
        ["DELETE", "/chat-threads/(?P<id>\\d+)", "delete_chat_thread", "require_admin"],
        ["GET", "/chat-threads/(?P<id>\\d+)/orders", "get_conversation_orders", "require_support"],
        ["GET", "/chat-threads/(?P<id>\\d+)/copilot", "get_copilot", "require_support"],
        ["POST", "/chat-threads/(?P<id>\\d+)/copilot/suggest", "copilot_suggest", "require_support"],
        ["POST", "/chat-threads/(?P<id>\\d+)/copilot/summary", "copilot_write_summary", "require_support"],
        ["PUT", "/chat-threads/(?P<id>\\d+)/copilot/summary", "copilot_save_summary", "require_support"],
        ["POST", "/chat-threads/(?P<id>\\d+)/copilot/translate", "copilot_translate", "require_support"],
        ["POST", "/chat-threads/(?P<id>\\d+)/copilot/translate-reply", "copilot_translate_reply", "require_support"],
        ["POST", "/chat-threads/(?P<id>\\d+)/copilot/originals", "copilot_keep_original", "require_support"],
        ["GET", "/cases", "list_cases", "require_support"],
        ["GET", "/cases/assignees", "list_case_assignees", "require_support"],
        ["GET", "/cases/by-conversation/(?P<id>\\d+)", "get_conversation_case", "require_support"],
        ["POST", "/cases/(?P<id>\\d+)/notes", "add_case_note", "require_support"],
        ["POST", "/cases/(?P<id>\\d+)/claim", "claim_case", "require_support"],
        ["POST", "/cases/(?P<id>\\d+)/assign", "assign_case", "require_support"],
        ["POST", "/cases/(?P<id>\\d+)/emails/(?P<email>\\d+)/resend", "resend_case_email", "require_support"],
        ["GET", "/tools/appointments", "list_appointments", "require_support"],
        ["POST", "/tools/appointments/(?P<id>\\d+)", "update_appointment", "require_support"],
        ["DELETE", "/tools/appointments/(?P<id>\\d+)", "delete_appointment", "require_admin"],
        ["DELETE", "/tools/appointments", "delete_all_appointments", "require_admin"],
        ["GET", "/tools/leads", "list_leads", "require_support"],
        ["POST", "/tools/leads/(?P<id>\\d+)", "update_lead", "require_support"],
        ["DELETE", "/tools/leads/(?P<id>\\d+)", "delete_lead", "require_admin"],
        ["DELETE", "/tools/leads", "delete_all_leads", "require_admin"],
        ["GET", "/tools/escalations", "list_escalations", "require_support"],
        ["POST", "/tools/escalations/(?P<id>\\d+)", "update_escalation", "require_support"],
        ["DELETE", "/tools/escalations/(?P<id>\\d+)", "delete_escalation", "require_admin"],
        ["DELETE", "/tools/escalations", "delete_all_escalations", "require_admin"],
        ["POST", "/product-sync", "trigger_product_sync", "require_admin"],
        ["GET", "/product-sync-status", "get_product_sync_status", "require_admin"],
        ["POST", "/upgrade-request", "upgrade_request", "require_admin"],
        ["GET", "/quota", "quota", "require_admin"],
        ["POST", "/billing/checkout-status", "billing_checkout_status", "require_admin"],
        ["POST", "/billing/checkout", "billing_checkout", "require_admin"],
        ["POST", "/billing/purchase-code", "billing_purchase_code", "require_admin"],
        ["POST", "/billing/purchase-code/verify", "billing_purchase_code_verify", "require_admin"],
        ["GET", "/billing/plans", "billing_plans", "require_admin"],
        ["POST", "/billing/portal", "billing_portal", "require_admin"],
        ["POST", "/billing/cancel", "billing_cancel", "require_admin"],
        ["GET", "/billing/subscription", "billing_subscription", "require_admin"],
        ["POST", "/billing/change-plan", "billing_change_plan", "require_admin"],
        ["POST", "/billing/reactivate", "billing_reactivate", "require_admin"],
        ["GET", "/billing/orders", "billing_orders", "require_admin"],
        ["POST", "/license/refresh", "license_refresh", "require_admin"],
        ["GET", "/visitors", "list_visitors", "require_support"],
        ["GET", "/wp-roles", "list_wp_roles", "require_admin"],
        ["GET", "/support-team", "list_support_team", "require_admin"],
        ["POST", "/support-team", "add_support_team_member", "require_admin"],
        ["GET", "/support-team/search", "search_support_team_candidates", "require_admin"],
        ["POST", "/support-team/invite", "invite_support_team_member", "require_admin"],
        ["DELETE", "/support-team/(?P<id>\\d+)", "remove_support_team_member", "require_admin"],
        ["GET", "/me/support-profile", "get_my_support_profile", "require_support"],
        ["POST", "/me/support-profile", "create_my_support_profile", "require_support"],
        ["GET", "/wp-users", "list_wp_users", "require_wp_admin"],
        ["POST", "/support-profiles/(?P<id>\\d+)/assign", "assign_profile", "require_admin"],
        ["GET", "/support-chat/threads", "list_support_threads", "require_admin"],
        ["GET", "/support-chat/threads/(?P<id>\\d+)/messages", "list_support_thread_messages", "require_admin"],
        ["GET", "/support-chat/state", "support_chat_state", "require_admin"],
        ["POST", "/support-chat/threads/(?P<id>\\d+)/close", "close_support_thread", "require_admin"],
        ["GET", "/contact-submissions", "list_contact_submissions", "require_support"],
        ["PATCH", "/contact-submissions/(?P<id>\\d+)", "update_contact_submission", "require_support"],
        ["DELETE", "/contact-submissions/(?P<id>\\d+)", "delete_contact_submission", "require_admin"],
        ["DELETE", "/contact-submissions", "delete_all_contact_submissions", "require_admin"],
        ["GET", "/ui-prefs", "get_ui_prefs", "require_support"],
        ["POST", "/ui-prefs", "save_ui_prefs", "require_support"],
        ["GET", "/feedback", "list_feedback", "require_support"],
        ["PATCH", "/feedback/(?P<id>\\d+)", "update_feedback", "require_support"],
        ["DELETE", "/feedback/(?P<id>\\d+)", "delete_feedback", "require_admin"],
        ["DELETE", "/feedback", "delete_all_feedback", "require_admin"],
    ];

    /**
     * [callback, permission callback] of an admin-ajax route, or [null, null].
     * The parameters the path fixes (the id) are set on $request.
     */
    private function ajax_route(string $method, string $route, WP_REST_Request $request): array
    {
        if ($route === "/report-share" && class_exists("AlphaRecall_Report")) {
            $share = ["GET" => "get_share", "POST" => "create_share", "DELETE" => "revoke_share"][$method] ?? null;
            if ($share !== null) {
                $report = AlphaRecall_Report::get_instance();
                return [[$report, $share], [$report, "can_manage"]];
            }
        }
        // The powered-by switch (Personalizzazione): registered by AlphaRecall_Connect.
        if ($route === "/branding/attribution" && class_exists("AlphaRecall_Connect")) {
            $attribution = ["GET" => "attribution_response", "POST" => "save_attribution"][$method] ?? null;
            if ($attribution !== null) {
                return [[AlphaRecall_Connect::class, $attribution], [AlphaRecall_Connect::class, "can_manage"]];
            }
        }
        if (class_exists("AlphaRecall_Rest_Team") && ($team = AlphaRecall_Rest_Team::ajax_route($this, $method, $route, $request))) {
            return $team;
        }
        if (class_exists("AlphaRecall_Rest_Inbox_Tools") && ($inbox_tools = AlphaRecall_Rest_Inbox_Tools::ajax_route($this, $method, $route, $request))) {
            return $inbox_tools;
        }
        if (class_exists("AlphaRecall_Rest_Quality") && ($quality = AlphaRecall_Rest_Quality::ajax_route($this, $method, $route, $request))) {
            return $quality;
        }
        if (class_exists("AlphaRecall_Rest_Zapier") && ($zapier = AlphaRecall_Rest_Zapier::ajax_route($this, $method, $route, $request))) {
            return $zapier;
        }
        foreach (self::AJAX_ROUTES as [$route_method, $pattern, $callback, $permission]) {
            if ($route_method !== $method || preg_match("#^" . $pattern . "$#", $route, $matches) !== 1) {
                continue;
            }
            foreach ($matches as $key => $value) {
                if (is_string($key)) {
                    $request->set_param($key, preg_match("/^\\d+$/", $value) === 1 ? (int) $value : $value);
                }
            }
            return [[$this, $callback], [$this, $permission]];
        }
        return [null, null];
    }

    public function ajax_admin(): void
    {
        try {
            $route = isset($_REQUEST["route"]) ? sanitize_text_field(wp_unslash((string) $_REQUEST["route"])) : "";
            $method = isset($_REQUEST["method"]) ? strtoupper(sanitize_text_field(wp_unslash((string) $_REQUEST["method"]))) : "GET";
            $nonce = isset($_REQUEST["nonce"]) ? sanitize_text_field(wp_unslash((string) $_REQUEST["nonce"])) : "";
            if (!wp_verify_nonce($nonce, "alpharecall_admin")) {
                wp_send_json_error(["error" => "Invalid nonce."], 403);
            }
            $request = new WP_REST_Request($method, "/alpharecall/v1" . $route);
            [$callback, $permission] = $this->ajax_route($method, $route, $request);
            if (!$callback) {
                wp_send_json_error(["error" => "Unsupported route."], 400);
            }
            // The REST route's own permission: administrators, the alpharecall_admin
            // role and, on the Messaggi and Richieste routes, the Team di supporto.
            if (!call_user_func($permission)) {
                wp_send_json_error(["error" => "Unauthorized."], 403);
            }
            // What the route itself fixed (the id in the path): neither the replayed query
            // parameters nor the replayed body may replace it.
            $from_route = $request->get_params();
            // "params" and "body" are JSON in a form field. Each is sanitized twice: as
            // text before it is decoded (the app escapes "<", ">", "&" and "%" inside the
            // JSON as \uXXXX, so sanitize_textarea_field() removes nothing a person
            // typed), then key by key and value by value once decoded.
            if (isset($_REQUEST["params"])) {
                $query = AlphaRecall_Sanitize::json_array(json_decode(sanitize_textarea_field(wp_unslash($_REQUEST["params"])), true));
                foreach ($query as $param_key => $value) {
                    if (!is_string($param_key) || array_key_exists($param_key, $from_route)) {
                        continue;
                    }
                    $request->set_param($param_key, $value);
                }
            }
            if (isset($_REQUEST["body"])) {
                $decoded = json_decode(sanitize_textarea_field(wp_unslash($_REQUEST["body"])), true);
                if (AlphaRecall_Sanitize::too_large($decoded)) {
                    wp_send_json_error(["error" => "Request body is too large."], 413);
                }
                $body = AlphaRecall_Sanitize::json($decoded);
                if (is_array($body)) {
                    // A JSON body outranks route parameters in WP_REST_Request, so the
                    // keys the route fixed are taken out of it.
                    $body = array_diff_key($body, $from_route);
                    $request->set_header("content-type", "application/json");
                    $request->set_body(wp_json_encode($body));
                }
            }
            // Bounds on the pagination parameters, wherever they came from.
            $req_page = $request->get_param("page");
            if ($req_page !== null) {
                $request->set_param("page", max(1, (int) $req_page));
            }
            $req_per_page = $request->get_param("per_page");
            if ($req_per_page !== null) {
                $request->set_param("per_page", max(1, min(100, (int) $req_per_page)));
            }
            $response = call_user_func($callback, $request);
            if (is_wp_error($response)) {
                // get_error_data() takes an error code, not a key: the status
                // sits in the data array of the error's own code.
                $error_data = $response->get_error_data();
                $status = is_array($error_data) ? (int) ($error_data["status"] ?? 0) : 0;
                $relayed = $this->ajax_relay(new WP_REST_Response(
                    ["error" => self::upstream_error_text($response)],
                    $status >= 400 && $status < 600 ? $status : 400
                ));
                wp_send_json_error($relayed->get_data(), $relayed->get_status());
            }
            if ($response instanceof WP_REST_Response) {
                $response = $this->ajax_relay($response);
                if ($response->get_status() >= 400) {
                    wp_send_json_error($response->get_data(), $response->get_status());
                }
                wp_send_json_success($response->get_data(), $response->get_status());
            }
            wp_send_json_success($response);
        } catch (Throwable $err) {
            // The text of an exception (paths, SQL, option names) stays in the
            // site's debug log; the Team di supporto has this nonce too (S075).
            AlphaRecall_Log::error("AlphaRecall admin-ajax route failed: " . get_class($err) . ": " . $err->getMessage());
            wp_send_json_error(["error" => "Errore interno."], 500);
        }
    }

    public function list_ingestions(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $limit = (int) ($request->get_param("limit") ?? 5);
        $limit = max(1, min(50, $limit));
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_ingestions($tenant_id, $limit);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function run_ingestion(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        // A sync asked without naming pages or posts reads what the owner last chose.
        $payload = self::json_body($request) + AlphaRecall_Content_Sync::scope();
        if (empty($payload["include_posts"]) && empty($payload["include_pages"])) {
            // Pages and posts both off: nothing to read. The API would look for the site's
            // sitemap instead and read all of it. The choice holds for the sync after an edit too.
            AlphaRecall_Content_Sync::remember_scope($payload);
            if (!empty($options["pending_ingestion"])) {
                $options["pending_ingestion"] = null;
                AlphaRecall_Settings::persist($options);
            }
            return new WP_REST_Response(["status" => "skipped"]);
        }
        if (!$tenant_id) {
            $exclude_patterns = AlphaRecall_Content_Sync::exclude_patterns($options);
            $options["pending_ingestion"] = AlphaRecall_Sanitize::pending_ingestion([
                "include_posts" => !empty($payload["include_posts"]),
                "include_pages" => !empty($payload["include_pages"]),
                "exclude_patterns" => $exclude_patterns,
                "mode" => $payload["mode"] ?? null,
                "replace_all" => isset($payload["replace_all"]) ? (bool) $payload["replace_all"] : null,
                // Carried through so the deferred run targets the same site the
                // request came from, matching the non-deferred payload below.
                "site_url" => !empty($payload["site_url"]) ? esc_url_raw((string) $payload["site_url"]) : home_url(),
            ]);
            AlphaRecall_Settings::persist($options);
            return new WP_REST_Response(
                ["status" => "pending", "message" => "Website not configured yet."],
                202
            );
        }
        $exclude_patterns = AlphaRecall_Content_Sync::exclude_patterns($options);
        $request_payload = AlphaRecall_Sanitize::pending_ingestion([
            "include_posts" => !empty($payload["include_posts"]),
            "include_pages" => !empty($payload["include_pages"]),
            "exclude_patterns" => $exclude_patterns,
            "mode" => $payload["mode"] ?? null,
            "replace_all" => isset($payload["replace_all"]) ? (bool) $payload["replace_all"] : null,
            "site_url" => !empty($payload["site_url"]) ? esc_url_raw((string) $payload["site_url"]) : home_url(),
        ]);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->start_ingestion($tenant_id, $request_payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        // The sync after a page edit reads what the owner chose here.
        AlphaRecall_Content_Sync::remember_scope($request_payload);
        return new WP_REST_Response($result);
    }

    public function upload_knowledge(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $items = (array) ($payload["items"] ?? []);
        if (!$items) {
            return new WP_REST_Response(["error" => "No items provided."], 400);
        }
        $sanitized = [];
        foreach ($items as $item) {
            $title = sanitize_text_field((string) ($item["title"] ?? "Upload"));
            $text = (string) ($item["text"] ?? "");
            $text = str_replace("\0", "", $text);
            $text = sanitize_textarea_field($text);
            if (!$text) {
                continue;
            }
            // In characters, as the dashboard counts them (it refuses a longer file) and the API reads them.
            $text = mb_substr($text, 0, 200000, "UTF-8");
            $source_url = sanitize_text_field((string) ($item["source_url"] ?? ""));
            $sanitized[] = [
                "title" => $title,
                "text" => $text,
                "source_url" => $source_url,
            ];
        }
        if (!$sanitized) {
            return new WP_REST_Response(["error" => "No valid items."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->upload_knowledge($tenant_id, ["items" => $sanitized]);
        if (is_wp_error($result)) {
            return $this->upload_refusal($result);
        }
        return new WP_REST_Response($result);
    }

    /** The API's refusal of an upload with its code ("pdf_space_full"): the dashboard has the sentence for it. */
    private function upload_refusal(WP_Error $error): WP_REST_Response
    {
        $body = ["error" => $error->get_error_message()];
        $code = (string) ($error->get_error_data()["code"] ?? "");
        if ($code !== "") {
            $body["code"] = $code;
        }
        return new WP_REST_Response($body, $this->upstream_status($error));
    }

    /**
     * Marks the reasons this route gives itself, in Italian, for the owner to read.
     * The dashboard shows a refusal's text only with this code: the API's own
     * messages (English, naming internals) come back through the same field.
     */
    public const PDF_REFUSED = "pdf_refused";

    public function upload_knowledge_pdf(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $files = $request->get_file_params();
        $file = $files["file"] ?? null;
        // Over upload_max_filesize PHP keeps no file; over post_max_size it drops the whole body, $_FILES included.
        $over_host_limit = is_array($file)
            ? in_array($file["error"] ?? null, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)
            : absint(wp_unslash($_SERVER["CONTENT_LENGTH"] ?? 0)) > (int) wp_max_upload_size();
        if ($over_host_limit) {
            $limit = size_format(min((int) wp_max_upload_size(), 50 * MB_IN_BYTES));
            return new WP_REST_Response([
                "error" => "Il PDF è troppo grande: su questo sito il limite è {$limit}.",
                "code" => self::PDF_REFUSED,
            ], 413);
        }
        if (!is_array($file) || ($file["error"] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
            return new WP_REST_Response(["error" => "Non hai selezionato nessun PDF.", "code" => self::PDF_REFUSED], 400);
        }
        if ($file["error"] !== UPLOAD_ERR_OK || empty($file["tmp_name"])) {
            return new WP_REST_Response(["error" => "Il caricamento del file non è riuscito. Riprova.", "code" => self::PDF_REFUSED], 400);
        }
        $filename = sanitize_file_name($file["name"] ?? "documento.pdf");
        $tmp_path = $file["tmp_name"];
        $size = (int) ($file["size"] ?? filesize($tmp_path));
        if ($size <= 0) {
            return new WP_REST_Response(["error" => "Questo PDF è vuoto.", "code" => self::PDF_REFUSED], 400);
        }
        if ($size > 50 * MB_IN_BYTES) {
            return new WP_REST_Response(["error" => "Il PDF è troppo grande: il limite è 50 MB.", "code" => self::PDF_REFUSED], 413);
        }
        if (strtolower((string) pathinfo($filename, PATHINFO_EXTENSION)) !== "pdf") {
            return new WP_REST_Response(["error" => "Puoi caricare solo file .pdf.", "code" => self::PDF_REFUSED], 415);
        }
        $magic = file_get_contents($tmp_path, false, null, 0, 5);
        if ($magic !== "%PDF-") {
            return new WP_REST_Response(["error" => "Questo file non sembra un PDF valido.", "code" => self::PDF_REFUSED], 415);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->upload_knowledge_pdf($tenant_id, $tmp_path, $filename);
        if (is_wp_error($result)) {
            return $this->upload_refusal($result);
        }
        return new WP_REST_Response($result);
    }

    public function knowledge_stats(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->knowledge_stats($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        // What the site publishes, beside what the assistant read of it (the coverage in Contenuti),
        // and the pages and posts choice its switches show.
        return new WP_REST_Response([
            "content_counts" => self::content_counts($options),
            "sync_scope" => AlphaRecall_Content_Sync::scope(),
        ] + $result);
    }

    public function save_business_profile(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $profile = $this->sanitize_business_profile(self::json_body($request));
        $previous_name = sanitize_text_field((string) (((array) ($options["business_profile"] ?? []))["name"] ?? ""));
        $options["business_profile"] = $profile;
        AlphaRecall_Settings::persist($options);
        if (!$tenant_id) {
            // The name goes to the API with the setup's other choices once the site has its account.
            if ($profile["name"] !== "" || $previous_name !== "") {
                $options["pending_tenant_settings"] = AlphaRecall_Sanitize::pending_tenant_settings(array_merge(
                    (array) ($options["pending_tenant_settings"] ?? []),
                    ["business_name" => $profile["name"]]
                ));
                AlphaRecall_Settings::persist($options);
            }
            return new WP_REST_Response(
                ["status" => "pending", "message" => "Website not configured yet."],
                202
            );
        }
        // "Nome dell'attività" is also who the e-mails about a support case come from.
        // Best effort: a failure here must not fail the profile. A name the owner
        // cleared is cleared there too (the e-mails then go out under the site's host).
        if ($profile["name"] !== "" || $previous_name !== "") {
            AlphaRecall_Client::get_instance()->update_tenant_settings($tenant_id, ["business_name" => mb_substr($profile["name"], 0, 80)]);
        }
        $prompt = AlphaRecall_Settings::build_prompt_from_profile($profile);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_prompt($tenant_id, [
            "prompt_text" => $prompt,
            "notes" => "Updated from WordPress onboarding",
        ]);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response(["status" => "ok"]);
    }

    public function chat_config(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        if (!$this->enforce_public_rate_limit($request, "chat_config")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $this->maybe_refresh_auto_config($options);
        $config = AlphaRecall_Chat::without_editor_settings((array) ($options["chat_config"] ?? []));
        $tenant_settings = (array) ($options["tenant_settings"] ?? []);
        $helpdesk_entries = [];
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if ($tenant_id && AlphaRecall_Chat::helpdesk_enabled($tenant_settings)) {
            // The same cache, stored copy, short wait and fields as the page render.
            $helpdesk_entries = AlphaRecall_Chat::faq_entries_for_page(AlphaRecall_Chat::helpdesk_entries($tenant_id));
        }
        $overrides = [
            "helpdeskEntries" => $helpdesk_entries,
            "chatbotName" => (string) ($tenant_settings["chatbot_name"] ?? ""),
            "chatbotTone" => (string) ($tenant_settings["chatbot_tone"] ?? ""),
        ];

        return new WP_REST_Response([
            "config" => array_merge(AlphaRecall_Chat::with_generated_texts($config, $tenant_settings), $overrides),
        ]);
    }

    /**
     * Pull tenant settings from the API while the auto-generated persona has
     * not arrived yet.
     *
     * The persona is produced by the worker minutes after onboarding queues the
     * content sync, and WordPress only refreshes its cached copy of tenant
     * settings when an admin loads the dashboard. A client who closes the tab
     * after the wizard would otherwise keep serving the default greeting
     * indefinitely.
     *
     * Called by the widget's background refresh (AlphaRecall_Chat::refresh_widget_data)
     * and by GET /chat-config, which widgets cached from older versions still ask.
     *
     * Self-limiting by design: once auto_config is present the first condition
     * is false forever, so the steady-state cost on this public endpoint is a
     * single array lookup. Until then it is one API call per 10 minutes.
     */
    public function maybe_refresh_auto_config(array &$options): void
    {
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id || !empty($options["tenant_settings"]["auto_config"])) {
            return;
        }
        if (get_transient("alpharecall_auto_config_poll")) {
            return;
        }
        set_transient("alpharecall_auto_config_poll", 1, 10 * MINUTE_IN_SECONDS);

        $result = AlphaRecall_Client::get_instance()->get_tenant_settings($tenant_id);
        if (is_wp_error($result) || !is_array($result)) {
            return;
        }
        $options = AlphaRecall_Settings::reload_options();
        if ((int) ($options["tenant_id"] ?? 0) !== $tenant_id) {
            return;
        }
        $options["tenant_settings"] = $this->sanitize_tenant_settings(
            $result,
            (array) ($options["tenant_settings"] ?? [])
        );
        AlphaRecall_Settings::persist($options);
    }

    public function get_tenant_settings(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->get_tenant_settings($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        $options = AlphaRecall_Settings::reload_options();
        if ((int) ($options["tenant_id"] ?? 0) !== $tenant_id) {
            return new WP_REST_Response(["error" => "The website connection changed. Please reload the page."], 409);
        }
        $options["tenant_settings"] = $this->sanitize_tenant_settings(
            (array) $result,
            (array) ($options["tenant_settings"] ?? [])
        );
        AlphaRecall_Settings::persist($options);
        return new WP_REST_Response($options["tenant_settings"]);
    }

    public function update_tenant_settings(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $input = self::json_body($request);
        if (!$tenant_id) {
            return $this->queue_tenant_settings($options, $input);
        }
        // Refuse an address the sanitizer would otherwise blank or keep as is
        // ("javascript:", "non-una-email", a webhook to 127.0.0.1): the admin
        // must learn it was not saved, and why.
        $lang = (string) ((($options["tenant_settings"] ?? [])["response_language"] ?? "it"));
        $invalid = self::tenant_settings_input_errors($input, $lang);
        if ($invalid) {
            return new WP_REST_Response([
                "error" => reset($invalid),
                "code" => "invalid_settings",
                "fields" => $invalid,
            ], 400);
        }
        $payload = $this->sanitize_tenant_settings_patch(
            $input,
            (array) ($options["tenant_settings"] ?? [])
        );
        if (empty($payload)) {
            // Shown after "Non salvato." by the dashboard (saveErrorText).
            return new WP_REST_Response([
                "error" => $lang !== "en-US" ? "Nessuna impostazione da salvare." : "There is no setting to save.",
            ], 400);
        }
        // Sites set up before support cases never sent their name: it goes with any save.
        $business_name = sanitize_text_field((string) (((array) ($options["business_profile"] ?? []))["name"] ?? ""));
        if ($business_name !== "") {
            $payload["business_name"] = mb_substr($business_name, 0, 80);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_tenant_settings($tenant_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        // Email notification settings live only in WP (consumed by
        // AlphaRecall_Email_Notifications); the API ignores them and won't echo them
        // back, so re-apply the sanitized patch values over the API response
        // before persisting locally.
        $merged = (array) $result;
        foreach (self::WP_ONLY_TENANT_KEYS as $key) {
            if (array_key_exists($key, $payload)) {
                $merged[$key] = $payload[$key];
            }
        }
        $options = AlphaRecall_Settings::reload_options();
        if ((int) ($options["tenant_id"] ?? 0) !== $tenant_id) {
            return new WP_REST_Response(["error" => "The website connection changed. Please reload the page."], 409);
        }
        $options["tenant_settings"] = $this->sanitize_tenant_settings(
            $merged,
            (array) ($options["tenant_settings"] ?? [])
        );
        AlphaRecall_Settings::persist($options);
        return new WP_REST_Response($options["tenant_settings"]);
    }

    /**
     * A settings save while the site has no account yet (the API was unreachable
     * at install): the setup's assistant name and style are kept and sent once the
     * account exists (AlphaRecall_Settings::drain_pending_tenant_settings()), so the
     * setup can go on. Anything else still needs the account.
     */
    private function queue_tenant_settings(array $options, array $input): WP_REST_Response
    {
        $sent = array_intersect_key($input, ["chatbot_name" => true, "chatbot_tone" => true]);
        $choices = AlphaRecall_Sanitize::pending_tenant_settings($sent);
        // Emptied again in the setup: the choice waiting for the account is taken back, never sent as an empty one.
        $cleared = array_filter($sent, static fn($value): bool => is_string($value) && trim($value) === "");
        if (!$sent || count($choices) + count($cleared) !== count($input)) {
            // The dashboard's apiFetch asks /bootstrap and retries on exactly this message.
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $options["pending_tenant_settings"] = AlphaRecall_Sanitize::pending_tenant_settings(
            array_merge((array) ($options["pending_tenant_settings"] ?? []), $choices, $cleared)
        );
        $options["tenant_settings"] = array_merge((array) ($options["tenant_settings"] ?? []), $choices, array_fill_keys(array_keys($cleared), ""));
        AlphaRecall_Settings::persist($options);
        return new WP_REST_Response(
            ["status" => "pending", "tenant_settings" => $options["tenant_settings"]],
            202
        );
    }

    private function integration_tenant_id(): int
    {
        $options = AlphaRecall_Settings::get_options();
        return (int) ($options["tenant_id"] ?? 0);
    }

    private function upstream_error_response(
        WP_Error $error,
        int $fallback_status = 502
    ): WP_REST_Response {
        $data = $error->get_error_data();
        $status = is_array($data) ? (int) ($data["status"] ?? 0) : 0;
        if ($status < 400 || $status > 599) {
            $status = $fallback_status;
        }
        return new WP_REST_Response(
            ["error" => self::upstream_error_text($error)],
            $status
        );
    }

    /**
     * The API's own sentence; when the API did not answer at all, WordPress's
     * transport error ("cURL error 28: ...", in English, with the host) goes to
     * the debug log and the admin reads a sentence.
     */
    public static function upstream_error_text(WP_Error $error): string
    {
        if (!in_array($error->get_error_code(), ["http_request_failed", "http_request_not_executed", "http_failure"], true)) {
            return $error->get_error_message();
        }
        AlphaRecall_Log::error("AlphaRecall upstream unreachable: " . $error->get_error_message());
        $lang = (string) ((AlphaRecall_Settings::get_options()["tenant_settings"] ?? [])["response_language"] ?? "it");
        return $lang !== "en-US"
            ? "Il servizio AlphaRecall non risponde. Riprova tra poco."
            : "The AlphaRecall service is not answering. Please try again shortly.";
    }

    private function integration_response(array|WP_Error $result): WP_REST_Response
    {
        if (is_wp_error($result)) {
            return $this->upstream_error_response($result, 502);
        }
        return new WP_REST_Response($result);
    }

    public function get_google_calendar_integration(): WP_REST_Response
    {
        $tenant_id = $this->integration_tenant_id();
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        return $this->integration_response(AlphaRecall_Client::get_instance()->get_google_calendar_integration($tenant_id));
    }

    public function start_google_calendar_oauth(): WP_REST_Response
    {
        $tenant_id = $this->integration_tenant_id();
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        // Built here, never taken from the browser: after consent Google's
        // callback sends the owner back to Integrazioni e canali on this site,
        // where the Google Calendar row reads the outcome and opens its dialog.
        $return_url = admin_url("admin.php?page=alpharecall-integrations&view=integrazioni");
        return $this->integration_response(AlphaRecall_Client::get_instance()->start_google_calendar_oauth($tenant_id, $return_url));
    }

    public function update_google_calendar_integration(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = $this->integration_tenant_id();
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        return $this->integration_response(AlphaRecall_Client::get_instance()->update_google_calendar_integration($tenant_id, self::json_body($request)));
    }

    public function delete_google_calendar_integration(): WP_REST_Response
    {
        $tenant_id = $this->integration_tenant_id();
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        return $this->integration_response(AlphaRecall_Client::get_instance()->delete_google_calendar_integration($tenant_id));
    }

    public function test_google_calendar_integration(): WP_REST_Response
    {
        $tenant_id = $this->integration_tenant_id();
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        return $this->integration_response(AlphaRecall_Client::get_instance()->test_google_calendar_integration($tenant_id));
    }

    public function get_google_calendar_metadata(): WP_REST_Response
    {
        $tenant_id = $this->integration_tenant_id();
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        return $this->integration_response(AlphaRecall_Client::get_instance()->get_google_calendar_metadata($tenant_id));
    }

    public function sync_google_calendar_integration(): WP_REST_Response
    {
        $tenant_id = $this->integration_tenant_id();
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        return $this->integration_response(AlphaRecall_Client::get_instance()->sync_google_calendar_integration($tenant_id));
    }

    public function get_woocommerce_integration(): WP_REST_Response
    {
        return new WP_REST_Response(AlphaRecall_WooCommerce::get_instance()->get_connection());
    }

    public function update_woocommerce_integration(WP_REST_Request $request): WP_REST_Response
    {
        return $this->integration_response(
            AlphaRecall_WooCommerce::get_instance()->save_connection(self::json_body($request))
        );
    }

    public function delete_woocommerce_integration(): WP_REST_Response
    {
        return $this->integration_response(AlphaRecall_WooCommerce::get_instance()->disconnect());
    }

    public function test_woocommerce_integration(WP_REST_Request $request): WP_REST_Response
    {
        return $this->integration_response(
            AlphaRecall_WooCommerce::get_instance()->test_connection(self::json_body($request))
        );
    }

    public function sync_woocommerce_integration(): WP_REST_Response
    {
        return $this->integration_response(AlphaRecall_WooCommerce::get_instance()->sync_products());
    }

    public function woocommerce_sync_status(): WP_REST_Response
    {
        return $this->integration_response(AlphaRecall_WooCommerce::get_instance()->sync_status());
    }

    public function woocommerce_order_lookup(WP_REST_Request $request): WP_REST_Response
    {
        return $this->integration_response(
            AlphaRecall_WooCommerce::get_instance()->lookup_order(self::json_body($request))
        );
    }

    public function woocommerce_customer_orders(WP_REST_Request $request): WP_REST_Response
    {
        return $this->integration_response(
            AlphaRecall_WooCommerce::get_instance()->customer_orders(self::json_body($request))
        );
    }

    /**
     * The order panel of a conversation in Messaggi: the API keeps which orders
     * the verified shopper looked up or opened a request for; the orders
     * themselves are read here, from this store, and go no further than the
     * staff member's browser. Read-only.
     */
    public function get_conversation_orders(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        $thread_id = absint($request["id"] ?? 0);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->conversation_orders($tenant_id, $thread_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        $links = array_values(array_filter(
            (array) ($result["orders"] ?? []),
            static fn($link): bool => is_array($link) && ($link["commerce_platform"] ?? "woocommerce") === "woocommerce"
        ));
        return new WP_REST_Response(AlphaRecall_WooCommerce_Orders::staff_panel($links));
    }

    public function shop_cart_stats(WP_REST_Request $request): WP_REST_Response
    {
        return new WP_REST_Response(AlphaRecall_Shop_Cart::stats((int) ($request->get_param("days") ?? 30)));
    }

    public function woocommerce_cart_link(WP_REST_Request $request): WP_REST_Response
    {
        return $this->integration_response(
            AlphaRecall_WooCommerce::get_instance()->cart_link(self::json_body($request))
        );
    }

    public function woocommerce_product_details(WP_REST_Request $request): WP_REST_Response
    {
        return $this->integration_response(AlphaRecall_WooCommerce_Help::product_details(self::json_body($request)));
    }

    public function woocommerce_shipping_quote(WP_REST_Request $request): WP_REST_Response
    {
        return $this->integration_response(AlphaRecall_WooCommerce_Help::shipping_quote(self::json_body($request)));
    }

    /**
     * Calendly and Zendesk (Integrazioni e canali): a thin proxy to the
     * tenant's /integrations/<slug> endpoints. A token or a client secret goes
     * to the API once, which keeps it encrypted; WordPress never stores it and
     * the API never sends it back. Only the fields the screen has are forwarded.
     */
    private function booking_ticket_call(string $slug, string $method, string $path = "", ?array $body = null): WP_REST_Response
    {
        $tenant_id = $this->integration_tenant_id();
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        return $this->integration_response(AlphaRecall_Client::get_instance()->integration($tenant_id, $slug, $method, $path, $body));
    }

    /** One value on one line (an account's name), or "". */
    private static function one_line(mixed $value): string
    {
        if (!is_string($value)) return "";
        $value = trim($value);
        return $value !== "" && strlen($value) <= 255 && !preg_match('/\s/', $value) ? $value : "";
    }

    public function get_calendly_integration(): WP_REST_Response
    {
        return $this->booking_ticket_call("calendly", "GET", "/state");
    }

    /** Calendly's consent page: the one way to connect (our Calendly app). The API builds the address. */
    public function start_calendly_oauth(): WP_REST_Response
    {
        return $this->booking_ticket_call("calendly", "POST", "/oauth/start", []);
    }

    public function get_calendly_event_types(): WP_REST_Response
    {
        return $this->booking_ticket_call("calendly", "GET", "/metadata");
    }

    public function update_calendly_integration(WP_REST_Request $request): WP_REST_Response
    {
        $sent = self::json_body($request);
        $type = is_string($sent["event_type_uri"] ?? null) ? trim($sent["event_type_uri"]) : "";
        if (!preg_match('#^https://api\.calendly\.com/event_types/[A-Za-z0-9_-]{1,128}$#', $type)) {
            return new WP_REST_Response(["error" => "Scegli un tipo di evento del tuo Calendly."], 422);
        }
        return $this->booking_ticket_call("calendly", "PUT", "", [
            "enabled" => array_key_exists("enabled", $sent) ? rest_sanitize_boolean($sent["enabled"]) : true,
            "event_type_uri" => $type,
        ]);
    }

    public function test_calendly_integration(): WP_REST_Response
    {
        return $this->booking_ticket_call("calendly", "POST", "/test", []);
    }

    public function delete_calendly_integration(): WP_REST_Response
    {
        return $this->booking_ticket_call("calendly", "DELETE");
    }

    public function get_zendesk_integration(): WP_REST_Response
    {
        return $this->booking_ticket_call("zendesk", "GET", "/state");
    }

    /** Zendesk's consent page: the one way to connect (our global client). The API builds the address. */
    public function start_zendesk_oauth(WP_REST_Request $request): WP_REST_Response
    {
        $subdomain = self::one_line(self::json_body($request)["subdomain"] ?? null);
        if ($subdomain === "") {
            return new WP_REST_Response(["error" => "Scrivi il nome del tuo Zendesk."], 422);
        }
        return $this->booking_ticket_call("zendesk", "POST", "/oauth/start", ["subdomain" => $subdomain]);
    }

    public function update_zendesk_integration(WP_REST_Request $request): WP_REST_Response
    {
        $sent = self::json_body($request);
        $events = array_values(array_intersect(
            ["escalation.created", "contact.created"],
            array_filter(is_array($sent["events"] ?? null) ? $sent["events"] : [], "is_string")
        ));
        $priority = is_string($sent["default_priority"] ?? null) ? $sent["default_priority"] : "";
        return $this->booking_ticket_call("zendesk", "PUT", "", [
            "enabled" => array_key_exists("enabled", $sent) ? rest_sanitize_boolean($sent["enabled"]) : true,
            // A handoff always opens a ticket: that is what the connection is for.
            "events" => in_array("escalation.created", $events, true) ? $events : array_merge(["escalation.created"], $events),
            "default_priority" => in_array($priority, ["low", "normal", "high", "urgent"], true) ? $priority : "normal",
        ]);
    }

    public function test_zendesk_integration(): WP_REST_Response
    {
        return $this->booking_ticket_call("zendesk", "POST", "/test", []);
    }

    public function delete_zendesk_integration(): WP_REST_Response
    {
        return $this->booking_ticket_call("zendesk", "DELETE");
    }

    /**
     * Staff alerts on Telegram and Slack: a thin proxy to the tenant's
     * /staff-alerts endpoints. The channel comes from the route, and a save
     * forwards only the settings the screen has (the Slack webhook address
     * goes to the API, which keeps it encrypted; WordPress never stores it).
     * Slack's own app is connected at Slack: the API gives the address to open
     * and, afterwards, the channels to choose from.
     */
    private function staff_alerts_call(string $method, string $path = "", ?array $body = null): WP_REST_Response
    {
        $tenant_id = $this->integration_tenant_id();
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        return $this->integration_response(AlphaRecall_Client::get_instance()->staff_alerts($tenant_id, $method, $path, $body));
    }

    /** "telegram" or "slack" from the route, or "" for anything else. */
    private static function staff_alert_channel(WP_REST_Request $request): string
    {
        $channel = (string) ($request["channel"] ?? "");
        return in_array($channel, ["telegram", "slack"], true) ? $channel : "";
    }

    private static function unknown_staff_alert_channel(): WP_REST_Response
    {
        return new WP_REST_Response(["error" => "Canale sconosciuto."], 404);
    }

    public function get_staff_alerts(): WP_REST_Response
    {
        return $this->staff_alerts_call("GET");
    }

    public function list_staff_alert_deliveries(WP_REST_Request $request): WP_REST_Response
    {
        $failed = rest_sanitize_boolean($request->get_param("failed") ?? false) ? 1 : 0;
        $limit = max(1, min(100, (int) ($request->get_param("limit") ?? 20) ?: 20));
        return $this->staff_alerts_call("GET", "/deliveries?failed={$failed}&limit={$limit}");
    }

    public function start_staff_alert_telegram(): WP_REST_Response
    {
        return $this->staff_alerts_call("POST", "/telegram/connect", []);
    }

    /** The Slack page where the owner adds our app to a workspace. The API builds the address. */
    public function start_staff_alert_slack(): WP_REST_Response
    {
        return $this->staff_alerts_call("POST", "/slack/connect", []);
    }

    /** The channels the Slack app was invited to. */
    public function list_staff_alert_slack_channels(): WP_REST_Response
    {
        return $this->staff_alerts_call("GET", "/slack/channels");
    }

    public function update_staff_alert_channel(WP_REST_Request $request): WP_REST_Response
    {
        $channel = self::staff_alert_channel($request);
        if ($channel === "") return self::unknown_staff_alert_channel();
        $sent = self::json_body($request);
        $body = [];
        foreach (["enabled", "include_contact_details"] as $flag) {
            if (array_key_exists($flag, $sent)) $body[$flag] = rest_sanitize_boolean($sent[$flag]);
        }
        if (isset($sent["events"]) && is_array($sent["events"])) {
            $body["events"] = array_values(array_filter($sent["events"], static fn($event) => is_string($event) && $event !== ""));
        }
        if (isset($sent["reminder_minutes"]) && is_numeric($sent["reminder_minutes"])) {
            $body["reminder_minutes"] = (int) $sent["reminder_minutes"];
        }
        if ($channel === "slack" && isset($sent["webhook_url"]) && is_string($sent["webhook_url"]) && trim($sent["webhook_url"]) !== "") {
            $body["webhook_url"] = trim($sent["webhook_url"]);
        }
        if ($channel === "slack" && isset($sent["channel_id"]) && is_string($sent["channel_id"])
            && preg_match('/^[A-Za-z0-9]{1,32}$/', trim($sent["channel_id"]))) {
            $body["channel_id"] = trim($sent["channel_id"]);
        }
        // The API reads the settings in this order; keep it stable for the tests and the logs.
        $ordered = [];
        foreach (["enabled", "events", "include_contact_details", "reminder_minutes", "webhook_url", "channel_id"] as $key) {
            if (array_key_exists($key, $body)) $ordered[$key] = $body[$key];
        }
        return $this->staff_alerts_call("PUT", "/" . $channel, $ordered);
    }

    public function delete_staff_alert_channel(WP_REST_Request $request): WP_REST_Response
    {
        $channel = self::staff_alert_channel($request);
        if ($channel === "") return self::unknown_staff_alert_channel();
        return $this->staff_alerts_call("DELETE", "/" . $channel);
    }

    public function test_staff_alert_channel(WP_REST_Request $request): WP_REST_Response
    {
        $channel = self::staff_alert_channel($request);
        if ($channel === "") return self::unknown_staff_alert_channel();
        return $this->staff_alerts_call("POST", "/" . $channel . "/test", []);
    }

    public function send_weekly_report_test(): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->send_weekly_report_test($tenant_id);
        if (is_wp_error($result)) {
            return $this->upstream_error_response($result, 502);
        }
        return new WP_REST_Response($result);
    }

    /**
     * Tenant settings persisted only in WordPress options — the backend API
     * neither stores nor echoes these keys.
     */
    private const WP_ONLY_TENANT_KEYS = [
        "email_notify_appointments",
        "email_notify_submissions",
        "email_notify_feedback",
        "notification_emails",
    ];

    public function update_tenant_retention(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        // Whitelist the retention fields only (Allegati: files sent in chats).
        $allowed = [
            "retention_chat_messages_days",
            "retention_analytics_events_days",
            "retention_contact_submissions_days",
            "retention_email_leads_days",
            "retention_appointments_days",
            "retention_feedbacks_days",
            "retention_event_registrations_days",
            "retention_chat_attachments_days",
        ];
        // The API's cap on visitor conversations (app/conversation_retention.py),
        // as it last reported it; 90 days until then.
        $conversation_max = (int) (($options["tenant_settings"] ?? [])["conversation_retention_max_days"] ?? 0);
        if ($conversation_max < 1) {
            $conversation_max = 90;
        }
        $body = [];
        foreach ($allowed as $key) {
            if (array_key_exists($key, $payload)) {
                $val = $payload[$key];
                if ($val === null) {
                    // Explicit null means unlimited retention. Preserve it so
                    // the API can distinguish "clear" from an omitted field.
                    $body[$key] = null;
                    continue;
                }
                $val = (int) $val;
                // Visitor conversations and their files are kept $conversation_max days at
                // most (API side: app/conversation_retention.py); the other data up to 10 years.
                $max = in_array($key, ["retention_chat_messages_days", "retention_chat_attachments_days"], true) ? $conversation_max : 3650;
                if ($val < 1 || $val > $max) {
                    // Shown after "Non salvato." by the dashboard (saveErrorText).
                    $lang = (string) ((($options["tenant_settings"] ?? [])["response_language"] ?? "it"));
                    return new WP_REST_Response([
                        "error" => $lang !== "en-US"
                            ? "Il periodo deve essere tra 1 e $max giorni."
                            : "The period must be between 1 and $max days.",
                        "field" => $key,
                    ], 400);
                }
                $body[$key] = $val;
            }
        }
        if (!$body) {
            return new WP_REST_Response(["status" => "no-op"], 200);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_tenant_retention($tenant_id, $body);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        // Keep the localized admin bootstrap in sync so a direct settings-page
        // reload renders the values just confirmed by the API.
        $current_settings = (array) ($options["tenant_settings"] ?? []);
        $options["tenant_settings"] = $this->sanitize_tenant_settings(
            array_merge($current_settings, (array) $result),
            $current_settings
        );
        AlphaRecall_Settings::persist($options);
        return new WP_REST_Response($result);
    }

    public function list_helpdesk(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_helpdesk($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function create_helpdesk(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->create_helpdesk($tenant_id, $payload);
        if (is_wp_error($result)) {
            // A 4xx (a duplicate category, a missing entry) is relayed as is: the admin maps it to Italian (faq-errors.ts).
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        delete_transient("alpharecall_helpdesk_chat_" . $tenant_id);
        return new WP_REST_Response($result);
    }

    public function update_helpdesk(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $entry_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$entry_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_helpdesk($tenant_id, $entry_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        delete_transient("alpharecall_helpdesk_chat_" . $tenant_id);
        return new WP_REST_Response($result);
    }

    public function delete_helpdesk(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $entry_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$entry_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_helpdesk($tenant_id, $entry_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        delete_transient("alpharecall_helpdesk_chat_" . $tenant_id);
        return new WP_REST_Response($result);
    }

    public function reorder_helpdesk(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->reorder_helpdesk($tenant_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        delete_transient("alpharecall_helpdesk_chat_" . $tenant_id);
        return new WP_REST_Response($result);
    }

    public function generate_helpdesk(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $max_pages = max(1, min(50, (int) ($payload["max_pages"] ?? 6)));

        // Fetch page content directly from WordPress DB — no HTTP round-trip
        $wp_pages = get_posts([
            "post_type"      => "page",
            "post_status"    => "publish",
            "has_password"   => false,
            "posts_per_page" => $max_pages,
            "orderby"        => "modified",
            "order"          => "DESC",
        ]);
        $pages_content = [];
        foreach ($wp_pages as $page) {
            $text = wp_strip_all_tags(apply_filters("the_content", $page->post_content));
            $text = preg_replace('/\s+/', ' ', $text);
            // Cap at 3000 chars per page to keep payload reasonable
            if (mb_strlen($text) > 3000) {
                $text = mb_substr($text, 0, 3000) . "…";
            }
            if (empty(trim($text))) {
                continue;
            }
            $pages_content[] = [
                "title"   => $page->post_title,
                "content" => trim($text),
                "url"     => get_permalink($page),
            ];
        }

        if (empty($pages_content)) {
            return new WP_REST_Response(["error" => "No published pages found with content."], 400);
        }

        $payload["pages"] = $pages_content;
        unset($payload["site_url"]); // not needed — content is inline

        $client = AlphaRecall_Client::get_instance();
        // The client waits up to 180 s for the LLM; PHP must not cut the
        // request off first (max_execution_time is 30 s on the site).
        @set_time_limit(200);
        $result = $client->generate_helpdesk($tenant_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        delete_transient("alpharecall_helpdesk_chat_" . $tenant_id);
        return new WP_REST_Response($result);
    }

    public function import_helpdesk(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->import_helpdesk($tenant_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        delete_transient("alpharecall_helpdesk_chat_" . $tenant_id);
        return new WP_REST_Response($result);
    }

    public function detect_branding(WP_REST_Request $request): WP_REST_Response
    {
        // Return cached result if available
        $cached = get_transient("alpharecall_branding_extracted");
        if (is_array($cached) && !$request->get_param("force")) {
            return new WP_REST_Response($cached);
        }
        $result = AlphaRecall_Branding::extract();
        set_transient("alpharecall_branding_extracted", $result, 30 * DAY_IN_SECONDS);
        return new WP_REST_Response($result);
    }

    public function generate_persona(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->generate_persona($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function list_helpdesk_categories(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_helpdesk_categories($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function create_helpdesk_category(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->create_helpdesk_category($tenant_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function update_helpdesk_category(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $category_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$category_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_helpdesk_category($tenant_id, $category_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_helpdesk_category(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $category_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$category_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_helpdesk_category($tenant_id, $category_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function list_support_profiles(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_support_profiles($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /**
     * How many operator profiles exist and how many the plan allows ({count,
     * limit, tier, plan}; limit null = no limit). The limit is the service's
     * (app/plans.py); the plugin only shows it (WordPress.org guideline 5).
     */
    public function support_profiles_limit(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->support_profiles_limit($tenant_id);
        if (is_wp_error($result)) {
            return $this->support_profile_error($result);
        }
        return new WP_REST_Response($result);
    }

    /**
     * An API refusal of a profile call, relayed: a 4xx keeps its status, the
     * API's code ("support_profile_limit") and, for that code, the count and
     * limit; anything else is a 502.
     */
    private function support_profile_error(WP_Error $error): WP_REST_Response
    {
        $data = (array) $error->get_error_data();
        $status = $this->upstream_status($error);
        $response = is_array($data["response"] ?? null) ? $data["response"] : [];
        $body = ["error" => $error->get_error_message()];
        $code = is_string($data["code"] ?? null) ? $data["code"] : (is_string($response["code"] ?? null) ? $response["code"] : "");
        if ($code !== "") {
            $body["code"] = $code;
        }
        foreach (["count", "limit"] as $key) {
            if (array_key_exists($key, $response) && ($response[$key] === null || is_int($response[$key]))) {
                $body[$key] = $response[$key];
            }
        }
        return new WP_REST_Response($body, $status);
    }

    public function create_support_profile(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        // The plan's profile limit is checked by the API (403 support_profile_limit).
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->create_support_profile($tenant_id, $payload);
        if (is_wp_error($result)) {
            return $this->support_profile_error($result);
        }
        return new WP_REST_Response($result);
    }

    public function update_support_profile(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $profile_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$profile_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_support_profile($tenant_id, $profile_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_support_profile(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $profile_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$profile_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_support_profile($tenant_id, $profile_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        // Clean up user meta for any users linked to this profile
        $linked_users = get_users([
            "meta_key" => "alpharecall_support_profile_id",
            "meta_value" => $profile_id,
        ]);
        foreach ($linked_users as $linked_user) {
            delete_user_meta($linked_user->ID, "alpharecall_support_profile_id");
        }
        return new WP_REST_Response($result);
    }

    // ──────────────────────────────────────────────────────────────────────────
    // Team management handlers (sub-project #15)
    // ──────────────────────────────────────────────────────────────────────────

    public function team_list_members(WP_REST_Request $request): WP_REST_Response
    {
        $options   = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_team_members($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function team_delete_member(WP_REST_Request $request): WP_REST_Response
    {
        $options   = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $member_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$member_id) {
            return new WP_REST_Response(["error" => "Richiesta non valida."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_team_member($tenant_id, $member_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response(null, 204);
    }

    public function list_wp_users(): WP_REST_Response
    {
        // Asked of the database: a shop's customers are thousands of users this list never shows,
        // and each one cost a capability lookup below.
        $users = get_users([
            "capability__in" => ["manage_options", "alpharecall_support"],
            "orderby" => "display_name",
            "order" => "ASC",
            "fields" => ["ID", "display_name", "user_email"],
        ]);
        $result = [];
        foreach ($users as $user) {
            if (!isset($user->ID)) continue;
            // Only include users who have support or admin capability
            $wp_user = new WP_User($user->ID);
            if (!$wp_user->has_cap("manage_options") && !$wp_user->has_cap("alpharecall_support")) {
                continue;
            }
            $result[] = [
                "id" => (int) $user->ID,
                "name" => $user->display_name,
                "email" => $user->user_email,
                "avatar_url" => get_avatar_url($user->ID, ["size" => 64]),
                "linked_profile_id" => (int) get_user_meta($user->ID, "alpharecall_support_profile_id", true),
            ];
        }
        return new WP_REST_Response($result);
    }

    /**
     * Atomic lock using wp_options — add_option is atomic at the DB level.
     * Returns true if lock acquired, false if already held.
     */
    private static function acquire_lock(string $key, int $ttl = 30): bool
    {
        global $wpdb;
        // Clean up expired locks
        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value < %s",
            $key,
            (string) time()
        ));
        // Atomic insert — fails if key already exists
        $result = $wpdb->query($wpdb->prepare(
            "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'no')",
            $key,
            (string) (time() + $ttl)
        ));
        return $result !== false && $result > 0;
    }

    private static function release_lock(string $key): void
    {
        global $wpdb;
        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$wpdb->options} WHERE option_name = %s",
            $key
        ));
    }

    public function assign_profile(WP_REST_Request $request): WP_REST_Response
    {
        $profile_id = absint($request["id"]);
        $body = self::json_body($request);
        $wp_user_id = isset($body["wp_user_id"]) ? absint($body["wp_user_id"]) : 0;
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if (!$profile_id) {
            return new WP_REST_Response(["error" => "Invalid parameters."], 400);
        }

        // Everything is checked before any link changes (S073): a refused
        // request leaves the profile where it was. 0 means unassign, which
        // only clears links and may clear one to a profile already deleted.
        if ($wp_user_id > 0) {
            $target_user = get_userdata($wp_user_id);
            if (!$target_user || (is_multisite() && !is_user_member_of_blog($wp_user_id))) {
                return new WP_REST_Response(["error" => "User not found"], 404);
            }
            if (!$target_user->has_cap("manage_options") && !$target_user->has_cap("alpharecall_support")) {
                return new WP_REST_Response(["error" => "User does not have support access"], 403);
            }
            // Only a profile of this site is stored: reply_attribution() sends it as the signature.
            $profile = AlphaRecall_Client::get_instance()->get_support_profile($tenant_id, $profile_id);
            if (is_wp_error($profile)) {
                if ($profile->get_error_code() === "support_profile_not_found") {
                    return new WP_REST_Response(["error" => "Support profile not found."], 404);
                }
                return new WP_REST_Response(["error" => $profile->get_error_message()], $this->upstream_status($profile));
            }
        }

        $lock_key = "alpharecall_lock_assign_{$profile_id}";
        if (!self::acquire_lock($lock_key, 15)) {
            return new WP_REST_Response(["error" => "Assignment in progress, try again"], 409);
        }

        try {
            // Clear any previous assignment of this profile
            $old_users = get_users([
                "meta_key" => "alpharecall_support_profile_id",
                "meta_value" => $profile_id,
            ]);
            foreach ($old_users as $old_user) {
                delete_user_meta($old_user->ID, "alpharecall_support_profile_id");
            }
            if ($wp_user_id > 0) {
                // One profile per account: this replaces the account's previous one.
                update_user_meta($wp_user_id, "alpharecall_support_profile_id", $profile_id);
            }
        } finally {
            self::release_lock($lock_key);
        }

        return new WP_REST_Response(["ok" => true, "profile_id" => $profile_id, "wp_user_id" => $wp_user_id]);
    }

    public function list_chat_threads(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $limit = (int) ($request->get_param("limit") ?? 50);
        $offset = (int) ($request->get_param("offset") ?? 0);
        $limit = $limit > 0 ? min(200, $limit) : 50;
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        // Messaggi and Ctrl K search on the server ("search", cleaned like the
        // Richieste one), within the inbox tab ("status") or one person's chats.
        $filters = array_intersect_key($this->list_filters($request), ["search" => true]);
        $status = $request->get_param("status");
        if (is_string($status) && preg_match('/^[a-z]+(?:,[a-z]+){0,7}$/', $status) === 1) {
            $filters["status"] = $status;
        }
        $visitor_id = (int) ($request->get_param("visitor_id") ?? 0);
        if ($visitor_id > 0) {
            $filters["visitor_id"] = $visitor_id;
        }
        // "Altri filtri" > Operatore: the chats a team member (support profile) replied in.
        $operator_id = (int) ($request->get_param("operator_id") ?? 0);
        if ($operator_id > 0 && $operator_id <= 2147483647) {
            $filters["operator_id"] = $operator_id;
        }
        // "Miei" / "Non assegnati": by who owns the conversation's support case.
        $case_owner = (string) ($request->get_param("case_owner") ?? "");
        if (in_array($case_owner, ["me", "none"], true)) {
            $filters["case_owner"] = $case_owner;
        }
        // A tag of the site's list (inbox tools): the conversations that carry it.
        $tag_id = (int) ($request->get_param("tag_id") ?? 0);
        if ($tag_id > 0 && $tag_id <= 2147483647) {
            $filters["tag_id"] = $tag_id;
        }
        // "Spam" / "Proposte": the conversations the spam shield set aside; every other view is the inbox
        // ("none", which leaves them out). The API shows a plugin that sends nothing everything.
        $spam = (string) ($request->get_param("spam") ?? "");
        $filters["spam"] = in_array($spam, ["spam", "pitch"], true) ? $spam : "none";
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_chat_threads(
            $tenant_id, $limit, max(0, $offset),
            rest_sanitize_boolean($request->get_param("favorites_only") ?? false),
            rest_sanitize_boolean($request->get_param("unread_only") ?? false),
            $filters
        );
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** Le persone (Messaggi): the people list, with the thread list's filters and a view. */
    public function list_people(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $limit = (int) ($request->get_param("limit") ?? 50);
        $limit = $limit > 0 ? min(200, $limit) : 50;
        $offset = max(0, (int) ($request->get_param("offset") ?? 0));
        $filters = array_intersect_key($this->list_filters($request), ["search" => true]);
        $view = (string) ($request->get_param("view") ?? "");
        if (in_array($view, ["attention", "ai", "all"], true)) {
            $filters["view"] = $view;
        }
        $operator_id = (int) ($request->get_param("operator_id") ?? 0);
        if ($operator_id > 0 && $operator_id <= 2147483647) {
            $filters["operator_id"] = $operator_id;
        }
        $case_owner = (string) ($request->get_param("case_owner") ?? "");
        if (in_array($case_owner, ["me", "none"], true)) {
            $filters["case_owner"] = $case_owner;
        }
        $tag_id = (int) ($request->get_param("tag_id") ?? 0);
        if ($tag_id > 0 && $tag_id <= 2147483647) {
            $filters["tag_id"] = $tag_id;
        }
        $spam = (string) ($request->get_param("spam") ?? "");
        $filters["spam"] = in_array($spam, ["spam", "pitch"], true) ? $spam : "none";
        // Altri filtri > Bloccati.
        if (in_array((string) ($request->get_param("banned") ?? ""), ["1", "true"], true)) {
            $filters["banned"] = "true";
        }
        $result = AlphaRecall_Client::get_instance()->list_people(
            $tenant_id, $limit, $offset,
            rest_sanitize_boolean($request->get_param("favorites_only") ?? false),
            rest_sanitize_boolean($request->get_param("unread_only") ?? false),
            $filters
        );
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($this->redact_visitor_tokens($result));
    }

    /** One person ("v<visitor id>" or "t<thread id>") with every conversation and their timeline. */
    public function get_person(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $person = (string) ($request["person"] ?? "");
        if (!$tenant_id || preg_match('/^[vt][0-9]{1,10}$/', $person) !== 1) {
            return new WP_REST_Response(["error" => "Unknown person."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->get_person($tenant_id, $person);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($this->redact_visitor_tokens($result));
    }

    public function get_chat_thread(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $thread_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->get_chat_thread($tenant_id, $thread_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function favorite_chat_thread(WP_REST_Request $request): WP_REST_Response
    {
        return $this->update_chat_inbox_state($request, "favorite_chat_thread");
    }

    /**
     * The team's call on a conversation: "spam" / "pitch" sets it aside, null ("Non è spam")
     * brings it back to the inbox for good. Only the label goes up.
     */
    public function label_chat_thread_spam(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        $thread_id = (int) $request->get_param("id");
        if (!$tenant_id || $thread_id <= 0) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $body = self::json_body($request);
        if (!array_key_exists("label", $body) || !in_array($body["label"], ["spam", "pitch", null], true)) {
            return new WP_REST_Response(["error" => "Etichetta non valida."], 422);
        }
        $result = AlphaRecall_Client::get_instance()->label_chat_thread_spam($tenant_id, $thread_id, $body["label"]);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function read_chat_thread(WP_REST_Request $request): WP_REST_Response
    {
        return $this->update_chat_inbox_state($request, "read_chat_thread");
    }

    /** One request for "mark all read" (the API validates the per-thread cursors and the 500 cap). */
    public function read_chat_threads(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        // Forwarded whole: the API refuses any key it does not know (422). Dropping keys
        // here would turn {all_unread, up_to_message_id} into an unbounded mark-all.
        // Identity always comes from tenant_headers(); a body field cannot set it.
        $payload = self::json_body($request);
        $result = AlphaRecall_Client::get_instance()->read_chat_threads($tenant_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** What GET /notifications/summary can read, in the order it reads them. */
    private const NOTIFICATION_SECTIONS = ["escalations", "appointments", "submissions", "feedback", "leads", "unread", "counts"];

    /**
     * The admin bell and the Inbox count polled six routes every 30 s, each a
     * full WordPress boot. This answers the same upstream reads in one
     * request: the newest escalations (50), appointments, contact
     * submissions, feedback and leads (20 each), the first page of unread
     * chats (200) and the inbox counts. `sections` (comma separated) picks
     * some; the default is all. The client has no parallel transport, so they
     * run one after another, server to API.
     *
     * Each section answers {ok: true, data} or {ok: false, status, error}, so
     * one failing read does not hide the others. A 429 ends the round at once
     * and the whole answer is that 429 (relay_rate_limit adds the API's
     * Retry-After). Every section refused with 403 (a plan without the Team
     * di supporto) answers 403, and relay_forbidden keeps the API's code for
     * the dashboard's notice. Any other failure stays inside its section: a
     * 404 or 422 of the whole answer would read as this route missing.
     */
    public function notifications_summary(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $raw = $request->get_param("sections");
        $wanted = self::NOTIFICATION_SECTIONS;
        if (is_string($raw) && trim($raw) !== "") {
            $asked = array_map("trim", explode(",", $raw));
            $wanted = array_values(array_intersect(self::NOTIFICATION_SECTIONS, $asked));
        }
        if (!$wanted) {
            return new WP_REST_Response(["error" => "No known section requested."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $reads = [
            "escalations" => fn() => $client->list_escalations($tenant_id, 50, 0),
            "appointments" => fn() => $client->list_appointments($tenant_id, 20, 0),
            "submissions" => fn() => $client->list_contact_submissions($tenant_id, ["limit" => 20]),
            "feedback" => fn() => $client->list_feedback($tenant_id, ["limit" => 20]),
            "leads" => fn() => $client->list_leads($tenant_id, 20, 0),
            // The inbox's, without what the spam shield set aside (as the Messaggi list and counts).
            "unread" => fn() => $client->list_chat_threads($tenant_id, 200, 0, false, true, ["spam" => "none"]),
            "counts" => fn() => $client->chat_thread_counts($tenant_id, "none"),
        ];
        $sections = [];
        $forbidden = 0;
        $last_error = null;
        foreach ($wanted as $name) {
            $result = $reads[$name]();
            if (!is_wp_error($result)) {
                $sections[$name] = ["ok" => true, "data" => $result];
                continue;
            }
            $status = $this->upstream_status($result);
            if ($status === 429) {
                // The rest would be refused too; the browser waits out the Retry-After.
                return new WP_REST_Response(["error" => $result->get_error_message()], 429);
            }
            $sections[$name] = ["ok" => false, "status" => $status, "error" => $result->get_error_message()];
            $forbidden += $status === 403 ? 1 : 0;
            $last_error = $result;
        }
        if ($last_error !== null && $forbidden === count($wanted)) {
            return new WP_REST_Response(["error" => $last_error->get_error_message()], 403);
        }
        return new WP_REST_Response(["sections" => $sections]);
    }

    public function chat_thread_counts(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        // The inbox's numbers, without what the spam shield set aside (its views have their own counts).
        $result = AlphaRecall_Client::get_instance()->chat_thread_counts($tenant_id, "none");
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    private function update_chat_inbox_state(WP_REST_Request $request, string $method): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        $thread_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        // Identity always comes from tenant_headers(), never from request data.
        $result = AlphaRecall_Client::get_instance()->$method($tenant_id, $thread_id, self::json_body($request));
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /**
     * Status to relay for an upstream failure: a 4xx from the API (a thread
     * that does not exist, a forbidden id) is the caller's answer, not a
     * gateway fault, and the SPA branches on it.
     */
    private function upstream_status(WP_Error $error, int $default = 502): int
    {
        $data = $error->get_error_data();
        $status = is_array($data) ? (int) ($data["status"] ?? 0) : 0;
        return $status >= 400 && $status < 500 ? $status : $default;
    }

    // GDPR Phase 1 — DSR handlers

    public function gdpr_export_visitor_by_id(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $visitor_id = absint($request["id"] ?? 0);
        if (!$tenant_id || !$visitor_id) {
            return new WP_REST_Response(["error" => "Invalid parameters."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->gdpr_export_visitor_by_id($tenant_id, $visitor_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function gdpr_erase_visitor_by_id(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $visitor_id = absint($request["id"] ?? 0);
        if (!$tenant_id || !$visitor_id) {
            return new WP_REST_Response(["error" => "Invalid parameters."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->gdpr_erase_visitor_by_id($tenant_id, $visitor_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function gdpr_rectify_visitor_by_id(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $visitor_id = absint($request["id"] ?? 0);
        if (!$tenant_id || !$visitor_id) {
            return new WP_REST_Response(["error" => "Invalid parameters."], 400);
        }
        $body = self::json_body($request);
        $allowed = array_intersect_key($body, array_flip(["display_name", "email", "phone"]));
        $result = AlphaRecall_Client::get_instance()->gdpr_rectify_visitor_by_id($tenant_id, $visitor_id, $allowed);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function list_chat_thread_messages(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $thread_id = (int) ($request["id"] ?? 0);
        $after = sanitize_text_field((string) ($request->get_param("after") ?? ""));
        // Transcript reads require a visitor capability at both proxy and API.
        // The API remains authoritative and verifies that it owns the thread.
        $visitor_token_raw = (string) ($request->get_header("X-Visitor-Token") ?? "");
        $visitor_token = sanitize_text_field($visitor_token_raw);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if (!$this->enforce_public_rate_limit($request, "chat_messages")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        if ($visitor_token === "") {
            return new WP_REST_Response(["error" => "Visitor token required."], 403);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_chat_thread_messages(
            $tenant_id,
            $thread_id,
            $after ?: null,
            $visitor_token
        );
        if (is_wp_error($result)) {
            $error_data = $result->get_error_data();
            $upstream_status = is_array($error_data) ? (int) ($error_data["status"] ?? 0) : 0;
            $status = in_array($upstream_status, [403, 404, 429], true) ? $upstream_status : 502;
            return new WP_REST_Response(["error" => $result->get_error_message()], $status);
        }
        return new WP_REST_Response($result);
    }

    /**
     * Who a team reply is signed with, decided here and never taken from the
     * browser. A support agent always answers as their own profile, created
     * from their WordPress name the first time. An admin may pick a profile
     * ("Rispondi come"); otherwise their own linked profile is used. The
     * WordPress display name is sent along as the fallback the API uses when
     * there is no profile (none yet, plan limit, profile deleted).
     */
    private function reply_attribution(array $payload): array
    {
        $user = wp_get_current_user();
        $linked = (int) get_user_meta($user->ID, "alpharecall_support_profile_id", true);
        if ($this->require_admin()) {
            $profile_id = absint($payload["profile_id"] ?? 0) ?: $linked;
        } else {
            $profile_id = $linked;
            if (!$profile_id) {
                $created = $this->create_my_support_profile(new WP_REST_Request());
                $profile_id = $created->get_status() < 300 ? (int) (((array) $created->get_data())["id"] ?? 0) : 0;
            }
        }
        // Visitors see this name: never the login or the e-mail (public_name).
        $name = AlphaRecall_Support_Role::public_name($user);
        // profile_avatar: null overrides whatever the browser sent; the API
        // takes the photo from the profile row.
        return [
            "profile_id" => $profile_id ?: null,
            "profile_name" => $name !== "" ? $name : null,
            "profile_avatar" => null,
        ];
    }

    public function create_chat_thread_message(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $thread_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $ids = AlphaRecall_Chat_Attachments::ids($payload["attachment_ids"] ?? null);
        if (is_wp_error($ids)) { return new WP_REST_Response(["error" => $ids->get_error_message()], 422); }
        $payload["attachment_ids"] = $ids;
        // Where the reply goes when the conversation has a case: the operator's choice, else the API decides.
        $payload["via"] = in_array($payload["via"] ?? null, ["chat", "email"], true) ? $payload["via"] : "auto";
        $payload = array_merge($payload, $this->reply_attribution($payload));
        $client = AlphaRecall_Client::get_instance();
        $result = $client->create_chat_thread_message($tenant_id, $thread_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        // The first reply of a person ticks "Rispondi a una chat" on Oggi (once).
        AlphaRecall_Settings::mark_first_step("reply");
        return new WP_REST_Response($result);
    }

    public function update_chat_thread(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $thread_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_chat_thread($tenant_id, $thread_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_chat_thread(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $thread_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_chat_thread($tenant_id, $thread_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /**
     * Support cases: a thin proxy to the tenant's /cases endpoints. Who acts
     * comes from the WordPress session (the actor headers and the public name),
     * never from the browser.
     */
    private function cases_call(string $method, string $path = "", ?array $body = null): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        $result = AlphaRecall_Client::get_instance()->cases($tenant_id, $method, $path, $body);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /**
     * Staff copilot: a thin proxy to the conversation's /copilot endpoints. The language the
     * staff read and write in is this site's, never the browser's word.
     */
    private function copilot_call(WP_REST_Request $request, string $method, string $path = "", ?array $body = null): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        $language = self::copilot_staff_language();
        if ($body !== null) {
            $body["staff_language"] = $language;
        } else {
            $path .= "?" . http_build_query(["staff_language" => $language], "", "&", PHP_QUERY_RFC3986);
        }
        $result = AlphaRecall_Client::get_instance()->copilot($tenant_id, absint($request["id"] ?? 0), $method, $path, $body);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        $response = new WP_REST_Response($result);
        $response->header("Cache-Control", "private, no-store");
        return $response;
    }

    /** The site's language as a two-letter code: what staff read the conversation in. */
    public static function copilot_staff_language(): string
    {
        $code = strtolower((string) preg_split("/[-_]/", (string) get_locale())[0]);
        return preg_match("/^[a-z]{2,3}$/", $code) === 1 ? $code : "it";
    }

    private static function copilot_text(WP_REST_Request $request, int $max): string
    {
        $body = self::json_body($request);
        $text = sanitize_textarea_field(is_string($body["text"] ?? null) ? $body["text"] : "");
        return mb_substr(trim($text), 0, $max);
    }

    public function get_copilot(WP_REST_Request $request): WP_REST_Response
    {
        return $this->copilot_call($request, "GET");
    }

    public function copilot_suggest(WP_REST_Request $request): WP_REST_Response
    {
        return $this->copilot_call($request, "POST", "/suggest", []);
    }

    public function copilot_write_summary(WP_REST_Request $request): WP_REST_Response
    {
        return $this->copilot_call($request, "POST", "/summary", []);
    }

    public function copilot_save_summary(WP_REST_Request $request): WP_REST_Response
    {
        $text = self::copilot_text($request, 4000);
        if ($text === "") return new WP_REST_Response(["error" => "Il riassunto non può essere vuoto."], 422);
        return $this->copilot_call($request, "PUT", "/summary", [
            "text" => $text, "author_name" => self::case_person_name(wp_get_current_user()),
        ]);
    }

    public function copilot_translate(WP_REST_Request $request): WP_REST_Response
    {
        return $this->copilot_call($request, "POST", "/translate", []);
    }

    public function copilot_translate_reply(WP_REST_Request $request): WP_REST_Response
    {
        $text = self::copilot_text($request, 20000);
        if ($text === "") return new WP_REST_Response(["error" => "Scrivi la risposta da tradurre."], 422);
        return $this->copilot_call($request, "POST", "/translate-reply", ["text" => $text]);
    }

    public function copilot_keep_original(WP_REST_Request $request): WP_REST_Response
    {
        $text = self::copilot_text($request, 20000);
        $message_id = absint(self::json_body($request)["message_id"] ?? 0);
        if ($text === "" || $message_id < 1) return new WP_REST_Response(["error" => "Richiesta non valida."], 422);
        return $this->copilot_call($request, "POST", "/originals", [
            "text" => $text, "message_id" => $message_id, "author_name" => self::case_person_name(wp_get_current_user()),
        ]);
    }

    /** The name a case shows for a team member: the public one, else the display name. */
    private static function case_person_name(object $user): string
    {
        $name = AlphaRecall_Support_Role::public_name($user);
        return $name !== "" ? $name : (string) ($user->display_name ?? "");
    }

    /** Who can own a case: the Team di supporto and the site's administrators. */
    private static function case_assignees(): array
    {
        $people = [];
        foreach (get_users(["role__in" => [AlphaRecall_Support_Role::ROLE, "administrator"], "orderby" => "display_name", "order" => "ASC"]) as $user) {
            $people[(int) $user->ID] = ["id" => (int) $user->ID, "name" => self::case_person_name($user), "is_self" => (int) $user->ID === get_current_user_id()];
        }
        return $people;
    }

    public function list_cases(WP_REST_Request $request): WP_REST_Response
    {
        $query = [
            "limit" => max(1, min(200, (int) ($request->get_param("limit") ?? 50))),
            "offset" => max(0, (int) ($request->get_param("offset") ?? 0)),
        ];
        $state = (string) ($request->get_param("state") ?? "");
        if (in_array($state, ["new", "open", "waiting_customer", "resolved"], true)) $query["state"] = $state;
        $assignee = (string) ($request->get_param("assignee") ?? "");
        if (in_array($assignee, ["mine", "unassigned"], true)) $query["assignee"] = $assignee;
        $search = sanitize_text_field((string) ($request->get_param("search") ?? ""));
        // The API refuses a search over 100 characters (case_routes.list_cases): cut it here.
        if ($search !== "") $query["search"] = mb_substr($search, 0, 100);
        return $this->cases_call("GET", "?" . http_build_query($query, "", "&", PHP_QUERY_RFC3986));
    }

    public function list_case_assignees(): WP_REST_Response
    {
        $response = new WP_REST_Response(["items" => array_values(self::case_assignees())]);
        $response->header("Cache-Control", "private, no-store");
        return $response;
    }

    public function get_conversation_case(WP_REST_Request $request): WP_REST_Response
    {
        return $this->cases_call("GET", "/by-conversation/" . absint($request["id"] ?? 0));
    }

    public function add_case_note(WP_REST_Request $request): WP_REST_Response
    {
        $body = self::json_body($request);
        $text = sanitize_textarea_field(is_string($body["body"] ?? null) ? $body["body"] : "");
        if (trim($text) === "") return new WP_REST_Response(["error" => "Scrivi la nota."], 422);
        return $this->cases_call("POST", "/" . absint($request["id"] ?? 0) . "/notes", [
            "body" => $text, "author_name" => self::case_person_name(wp_get_current_user()),
        ]);
    }

    public function claim_case(WP_REST_Request $request): WP_REST_Response
    {
        return $this->cases_call("POST", "/" . absint($request["id"] ?? 0) . "/claim", [
            "name" => self::case_person_name(wp_get_current_user()),
        ]);
    }

    public function assign_case(WP_REST_Request $request): WP_REST_Response
    {
        $body = self::json_body($request);
        $user_id = absint($body["wp_user_id"] ?? 0);
        $payload = ["wp_user_id" => null, "author_name" => self::case_person_name(wp_get_current_user())];
        if ($user_id > 0) {
            // Only a person of this site's team, under the name the site knows them by.
            $person = self::case_assignees()[$user_id] ?? null;
            if (!$person) return new WP_REST_Response(["error" => "Questa persona non fa parte del team."], 422);
            $payload["wp_user_id"] = $user_id;
            $payload["name"] = $person["name"];
        }
        return $this->cases_call("POST", "/" . absint($request["id"] ?? 0) . "/assign", $payload);
    }

    public function resend_case_email(WP_REST_Request $request): WP_REST_Response
    {
        return $this->cases_call("POST", "/" . absint($request["id"] ?? 0) . "/emails/" . absint($request["email"] ?? 0) . "/resend", []);
    }

    /** ?alpharecall_case=<token> in a case e-mail: the conversation and a session for it. */
    public function visitor_case_link(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) return new WP_REST_Response(["error" => "Website not configured."], 400);
        if (!$this->enforce_public_rate_limit($request, "case_link", 20)) {
            return new WP_REST_Response(["error" => "Troppe richieste. Riprova tra poco."], 429);
        }
        $body = self::json_body($request);
        $token = is_string($body["token"] ?? null) ? trim($body["token"]) : "";
        if (preg_match('/^[A-Za-z0-9_-]{20,64}$/', $token) !== 1) {
            return new WP_REST_Response(["error" => "Questo link non è valido.", "code" => "case_link_invalid"], 404);
        }
        // The visitor token this browser already holds: with the conversation's own the
        // API changes nothing, with any other (or none) it moves the session to this browser.
        $holder = is_string($body["visitor_token"] ?? null) ? trim($body["visitor_token"]) : "";
        if (preg_match('/^[A-Za-z0-9_-]{32,128}$/', $holder) !== 1) {
            $holder = "";
        }
        $headers = array_merge($this->shield_headers($request, false), ["X-AlphaRecall-Client-IP" => self::client_ip()]);
        $result = AlphaRecall_Client::get_instance()->visitor_case_link($tenant_id, $token, $headers, $holder);
        if (is_wp_error($result)) {
            $status = $this->upstream_status($result);
            // A link another browser already used is not an expired one (both 410): the API's code tells them apart.
            $data = $result->get_error_data();
            $used = is_array($data) && ($data["code"] ?? "") === "case_link_used";
            return new WP_REST_Response([
                "error" => $result->get_error_message(),
                "code" => $status === 410 ? ($used ? "case_link_used" : "case_link_expired") : "case_link_invalid",
            ], $status);
        }
        $allowed = array_intersect_key((array) $result, ["thread_id" => true, "visitor_token" => true, "reference" => true, "state" => true]);
        $response = new WP_REST_Response($allowed);
        $response->header("Cache-Control", "private, no-store");
        return $response;
    }

    public function generate_chat_thread_title(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $thread_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->generate_chat_thread_title($tenant_id, $thread_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function list_documents(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $limit = (int) ($request->get_param("limit") ?? 100);
        $limit = max(1, min(500, $limit));
        $offset = max(0, min(100000, (int) ($request->get_param("offset") ?? 0)));
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_documents($tenant_id, $limit, $offset);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_document(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $source_id = sanitize_text_field((string) ($request["source_id"] ?? ""));
        if (!$tenant_id || !$source_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_document($tenant_id, $source_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /**
     * The Richieste list filters every collection accepts: a server-side text
     * search and the per-status counts. Anything else is not forwarded.
     */
    private function list_filters(WP_REST_Request $request): array
    {
        $filters = [];
        $raw = $request->get_param("search");
        // The text as typed ("100%", "<b>" included): it only travels as a
        // query parameter and the API binds it, so only control characters
        // and broken UTF-8 go. An array (?search[]=x) is not a search.
        $search = is_scalar($raw)
            ? trim((string) preg_replace('/[\x00-\x1F\x7F]+/', " ", wp_check_invalid_utf8((string) $raw)))
            : "";
        if ($search !== "") {
            $filters["search"] = mb_substr($search, 0, 200);
        }
        if (rest_sanitize_boolean($request->get_param("with_counts") ?? false)) {
            $filters["with_counts"] = 1;
        }
        return $filters;
    }

    public function list_appointments(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $limit = (int) ($request->get_param("limit") ?? 50);
        $offset = (int) ($request->get_param("offset") ?? 0);
        $with_total = rest_sanitize_boolean($request->get_param("with_total") ?? false);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_appointments($tenant_id, $limit, $offset, $with_total, $this->list_filters($request));
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /**
     * Support agents only move a request between states (Richieste). Anything
     * else on it, such as an appointment's time or a lead's details, stays
     * with admins.
     */
    private function status_only_for_support(WP_REST_Request $request): ?WP_REST_Response
    {
        if ($this->require_admin()) {
            return null;
        }
        $payload = self::json_body($request);
        if (array_keys($payload) === ["status"] && is_string($payload["status"])) {
            return null;
        }
        return new WP_REST_Response(["error" => "Support agents can only change the status."], 403);
    }

    /**
     * The paging of a filter ("Seleziona tutte le N"): the explicit all, and the
     * cursor and frozen scope the API answered on the previous page.
     */
    private const BULK_PAGING_KEYS = ["all", "after", "upto_id"];

    /** The keys a bulk status change may carry: which records, the column they move to, the paging. */
    private const BULK_STATUS_KEYS = ["column", "items", "filter", "all", "after", "upto_id"];

    /**
     * status_only_for_support, for Richieste's bulk status change: a support
     * agent's request may carry the records and the column they move to, and
     * nothing else.
     */
    private function bulk_status_only_for_support(WP_REST_Request $request): ?WP_REST_Response
    {
        if ($this->require_admin()) {
            return null;
        }
        $payload = self::json_body($request);
        $extra = array_diff(array_keys($payload), self::BULK_STATUS_KEYS);
        if ($extra === [] && is_string($payload["column"] ?? null)) {
            return null;
        }
        return new WP_REST_Response(["error" => "Support agents can only change the status."], 403);
    }

    /** The listed top-level keys of the JSON body, nothing else. */
    private static function bulk_body(WP_REST_Request $request, array $keys): array
    {
        $body = array_intersect_key(self::json_body($request), array_flip($keys));
        // JSON objects decode to PHP arrays: an empty filter ({} = the whole
        // list, "Tutte") would go upstream as [] and be refused. The filter,
        // the frozen scope and a Richieste cursor are objects.
        foreach (["filter", "upto_id", "after"] as $key) {
            if (isset($body[$key]) && is_array($body[$key])) {
                $body[$key] = (object) $body[$key];
            }
        }
        return $body;
    }

    /**
     * Run one bulk call upstream: the API answers {done, failed} (and, for a
     * filter, {next_after, upto_id}: the SPA calls again until next_after is null). Identity and
     * tenant come from the client's own headers, never from the body.
     */
    private function bulk_forward(string $method, array $payload): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->$method($tenant_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** Richieste > Elenco: move many records to a column. Support may (status only). */
    public function bulk_request_status(WP_REST_Request $request): WP_REST_Response
    {
        if ($denied = $this->bulk_status_only_for_support($request)) {
            return $denied;
        }
        return $this->bulk_forward("bulk_request_status", self::bulk_body($request, self::BULK_STATUS_KEYS));
    }

    /** Richieste > Elenco and Registro strumenti: delete many records (admins). */
    public function bulk_request_delete(WP_REST_Request $request): WP_REST_Response
    {
        return $this->bulk_forward("bulk_request_delete", self::bulk_body($request, ["items", "filter", ...self::BULK_PAGING_KEYS]));
    }

    /** Messaggi > Conversazioni: close, reopen, mark read or delete many chats. */
    public function bulk_chat_threads(WP_REST_Request $request): WP_REST_Response
    {
        $payload = self::bulk_body($request, ["action", "ids", "filter", ...self::BULK_PAGING_KEYS]);
        // "Seleziona tutte le N" of the inbox: never the conversations the spam shield set aside.
        if (isset($payload["filter"]) && is_object($payload["filter"])) {
            $spam = (string) ($payload["filter"]->spam ?? "");
            $payload["filter"]->spam = in_array($spam, ["spam", "pitch"], true) ? $spam : "none";
        }
        // The route is the support team's (close, reopen, read ...); deleting is the administrators', as for one conversation.
        if (($payload["action"] ?? "") === "delete" && !$this->require_admin()) {
            return new WP_REST_Response(["error" => "Solo un amministratore può eliminare le conversazioni.", "code" => "rest_forbidden"], 403);
        }
        return $this->bulk_forward("bulk_chat_threads", $payload);
    }

    /** Messaggi > Contatti: ban (one reason for all) or unban many people. */
    public function bulk_visitors(WP_REST_Request $request): WP_REST_Response
    {
        $payload = self::bulk_body($request, ["action", "ban_reason", "ids", "filter", ...self::BULK_PAGING_KEYS]);
        if (isset($payload["ban_reason"])) {
            $payload["ban_reason"] = sanitize_text_field((string) $payload["ban_reason"]);
        }
        return $this->bulk_forward("bulk_visitors", $payload);
    }

    /** Messaggi > Contatti: GDPR erasure of many people (WordPress administrators only). */
    public function gdpr_bulk_erase_visitors(WP_REST_Request $request): WP_REST_Response
    {
        return $this->bulk_forward("gdpr_bulk_erase_visitors", self::bulk_body($request, ["ids", "filter", ...self::BULK_PAGING_KEYS]));
    }

    /** Addestramento > Contenuti: take many sources out of the knowledge base. */
    public function bulk_delete_documents(WP_REST_Request $request): WP_REST_Response
    {
        $raw = self::json_body($request)["source_ids"] ?? [];
        $ids = is_array($raw)
            ? array_values(array_filter(array_map(
                static fn($id) => is_scalar($id) ? sanitize_text_field((string) $id) : "",
                $raw
            ), static fn($id) => $id !== ""))
            : [];
        return $this->bulk_forward("bulk_delete_documents", ["source_ids" => $ids]);
    }

    /** Addestramento > FAQ: switch on or off, approve or delete many entries. */
    public function bulk_helpdesk(WP_REST_Request $request): WP_REST_Response
    {
        return $this->bulk_forward("bulk_helpdesk", self::bulk_body($request, ["action", "ids"]));
    }

    public function update_appointment(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $appointment_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$appointment_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if ($denied = $this->status_only_for_support($request)) {
            return $denied;
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_appointment($tenant_id, $appointment_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_appointment(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $appointment_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$appointment_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_appointment($tenant_id, $appointment_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function list_leads(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $limit = (int) ($request->get_param("limit") ?? 50);
        $offset = (int) ($request->get_param("offset") ?? 0);
        $with_total = rest_sanitize_boolean($request->get_param("with_total") ?? false);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_leads($tenant_id, $limit, $offset, $with_total, $this->list_filters($request));
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function update_lead(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $lead_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$lead_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if ($denied = $this->status_only_for_support($request)) {
            return $denied;
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_lead($tenant_id, $lead_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_lead(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $lead_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$lead_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_lead($tenant_id, $lead_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_all_leads(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_all_leads($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_all_appointments(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_all_appointments($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_all_contact_submissions(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_all_contact_submissions($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** Richieste > Altre azioni: every escalation record (the conversations stay). */
    public function delete_all_escalations(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->delete_all_escalations($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** Richieste > an escalation's menu > Elimina (the conversation stays). Admins only. */
    public function delete_escalation(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->delete_escalation($tenant_id, $id);
        // The API's 404 (not this site's record) reaches the browser as a 404.
        return is_wp_error($result) ? $this->upstream_error_response($result) : new WP_REST_Response($result);
    }

    /** Richieste > a feedback's menu > Elimina. Admins only. */
    public function delete_feedback(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->delete_feedback($tenant_id, $id);
        return is_wp_error($result) ? $this->upstream_error_response($result) : new WP_REST_Response($result);
    }

    /** Richieste > Altre azioni: every feedback record. */
    public function delete_all_feedback(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->delete_all_feedback($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function list_escalations(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $limit = (int) ($request->get_param("limit") ?? 50);
        $offset = (int) ($request->get_param("offset") ?? 0);
        $with_total = rest_sanitize_boolean($request->get_param("with_total") ?? false);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_escalations($tenant_id, $limit, $offset, $with_total, $this->list_filters($request));
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function update_escalation(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $escalation_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$escalation_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if ($denied = $this->status_only_for_support($request)) {
            return $denied;
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_escalation($tenant_id, $escalation_id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function list_contact_submissions(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $params = [];
        foreach (["limit", "offset", "status", "with_total"] as $key) {
            $val = AlphaRecall_Sanitize::json($request->get_param($key));
            if ($val !== null) {
                $params[$key] = $val;
            }
        }
        $params += $this->list_filters($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_contact_submissions($tenant_id, $params);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function update_contact_submission(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if ($denied = $this->status_only_for_support($request)) {
            return $denied;
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_contact_submission($tenant_id, $id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function delete_contact_submission(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->delete_contact_submission($tenant_id, $id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function list_feedback(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $params = [];
        foreach (["limit", "offset", "status", "with_total"] as $key) {
            $val = AlphaRecall_Sanitize::json($request->get_param($key));
            if ($val !== null) {
                $params[$key] = $val;
            }
        }
        $params += $this->list_filters($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_feedback($tenant_id, $params);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function update_feedback(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if ($denied = $this->status_only_for_support($request)) {
            return $denied;
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->update_feedback($tenant_id, $id, $payload);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function trigger_product_sync(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->trigger_product_sync($tenant_id);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        return new WP_REST_Response($result);
    }

    public function get_product_sync_status(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->get_product_sync_status($tenant_id);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        return new WP_REST_Response($result);
    }

    /**
     * Validate a WooCommerce coupon code. Called by the backend coupon_check tool.
     * Returns coupon details if valid, or an error if not.
     */
    public function wc_validate_coupon(WP_REST_Request $request): WP_REST_Response
    {
        // The store connected and "Verifica coupon" on in Addestramento > Strumenti.
        if (!AlphaRecall_WooCommerce::get_instance()->ability_enabled("coupon_check")) {
            return new WP_REST_Response(["valid" => false, "message" => "Coupon validation is disabled."], 404);
        }
        if (!class_exists("WooCommerce")) {
            return new WP_REST_Response(["valid" => false, "reason" => "unavailable", "message" => "WooCommerce is not active."], 200);
        }
        $code = sanitize_text_field($request->get_param("code") ?? "");
        if (empty($code)) {
            return new WP_REST_Response(["valid" => false, "message" => "No coupon code provided."], 400);
        }
        try {
            $coupon = new \WC_Coupon($code);
            if (!$coupon->get_id() || get_post_status($coupon->get_id()) !== "publish") {
                return new WP_REST_Response(["valid" => false, "code" => $code, "reason" => "not_found", "message" => "Coupon not found."]);
            }
            // "code" echoes the code as the visitor wrote it (WooCommerce stores it lowercase).
            // A visitor asking "is this code valid?" has no cart here, so only what
            // belongs to the code itself decides: it exists, has not expired and has
            // uses left. WC_Discounts would check an empty cart and call a code with
            // a minimum spend invalid; cart rules are returned as conditions instead.
            $expires = $coupon->get_date_expires();
            if ($expires && $expires->getTimestamp() < time()) {
                return new WP_REST_Response([
                    "valid" => false,
                    "code" => $code,
                    "reason" => "expired",
                    "expiry_date" => $expires->format("Y-m-d"),
                    "message" => "This coupon has expired.",
                ]);
            }
            $usage_limit = $coupon->get_usage_limit();
            if ($usage_limit && $coupon->get_usage_count() >= $usage_limit) {
                return new WP_REST_Response([
                    "valid" => false,
                    "code" => $code,
                    "reason" => "usage_limit_reached",
                    "message" => "This coupon has reached its usage limit.",
                ]);
            }
            $discount_type = $coupon->get_discount_type();
            $amount = $coupon->get_amount();
            if ($discount_type === "percent") {
                $discount_text = $amount . "% off";
            } elseif ($discount_type === "fixed_cart") {
                $discount_text = wp_strip_all_tags(wc_price($amount)) . " off your cart";
            } elseif ($discount_type === "fixed_product") {
                $discount_text = wp_strip_all_tags(wc_price($amount)) . " off per product";
            } else {
                $discount_text = $amount . " " . $discount_type;
            }
            $result = [
                "valid" => true,
                "code" => $code,
                "discount_type" => $discount_type,
                "discount_value" => (float) $amount,
                "discount_text" => $discount_text,
                // No description or usage count: the store's own notes, which shoppers never see.
                "free_shipping" => $coupon->get_free_shipping(),
                "expiry_date" => $coupon->get_date_expires() ? $coupon->get_date_expires()->format("Y-m-d") : null,
                "minimum_amount" => $coupon->get_minimum_amount() ? (float) $coupon->get_minimum_amount() : null,
                "maximum_amount" => $coupon->get_maximum_amount() ? (float) $coupon->get_maximum_amount() : null,
                "usage_limit" => $coupon->get_usage_limit() ?: null,
                "currency" => get_woocommerce_currency(),
                // Cart rules the code still has to meet at checkout.
                "product_restricted" => !empty($coupon->get_product_ids()) || !empty($coupon->get_product_categories()),
                "email_restricted" => !empty($coupon->get_email_restrictions()),
                "individual_use" => (bool) $coupon->get_individual_use(),
            ];
            return new WP_REST_Response($result);
        } catch (\Exception $e) {
            return new WP_REST_Response(["valid" => false, "code" => $code, "message" => "Error validating coupon."], 500);
        }
    }

    public function chat(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if (!$this->enforce_public_rate_limit($request, "chat")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $request_body = self::json_body($request);
        $attachment_ids = AlphaRecall_Chat_Attachments::ids($request_body["attachment_ids"] ?? null);
        if (is_wp_error($attachment_ids)) {
            return new WP_REST_Response(["error" => $attachment_ids->get_error_message()], 422);
        }
        $payload = $this->normalize_chat_payload($request_body);
        $payload["attachment_ids"] = $attachment_ids;
        $client = AlphaRecall_Client::get_instance();
        $tenant_key = $client->get_tenant_key();
        if (!$tenant_key) {
            return new WP_REST_Response(["error" => "Tenant API key unavailable."], 502);
        }
        // The visitor's cart, as in the stream (AlphaRecall_Chat::handle_chat_stream); a test turn has none.
        $shop_cart = AlphaRecall_Chat::wants_full_chat_reply($request) ? null : AlphaRecall_Shop_Cart::for_turn();
        unset($payload["shop_cart"]);
        if ($shop_cart) {
            $payload["shop_cart"] = $shop_cart;
        }
        // Prova's questions are a test, not a conversation of the site.
        $prova = AlphaRecall_Chat::wants_full_chat_reply($request);
        if (!$prova) {
            $this->queue_analytics($tenant_id, [
                "kind" => "conversation",
                "data" => [
                    "source" => "wordpress",
                    "direction" => "inbound",
                ],
            ]);
        }
        $headers = [
            "X-Tenant-Key" => $tenant_key,
            "X-AlphaRecall-Client-IP" => self::client_ip(),
        ];
        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        if ($visitor_token === "" && isset($request_body["visitor_token"])) {
            $visitor_token = sanitize_text_field((string) $request_body["visitor_token"]);
        }
        if ($visitor_token !== "") {
            $headers["X-Visitor-Token"] = $visitor_token;
        }
        $device_id = $this->device_id_header($request);
        if ($device_id !== "") {
            $headers["X-AlphaRecall-Device-Id"] = $device_id;
        }
        $pow = $this->pow_header($request);
        if ($pow !== "") {
            $headers["X-AlphaRecall-PoW"] = $pow;
        }
        $headers = array_merge($headers, $this->shield_headers($request), $this->prova_test_headers($request));
        $headers += AlphaRecall_Chat::shopper_headers();
        // A Polylang site: the language of the page the visitor is on.
        $headers += class_exists("AlphaRecall_Languages") ? AlphaRecall_Languages::page_headers() : [];
        self::allow_chat_wait();
        $result = $client->raw_request("POST", "/inference/{$tenant_id}/invoke", $payload, $headers, self::CHAT_TIMEOUT);
        if (is_wp_error($result)) {
            $pow_response = $this->relay_pow_challenge($result, $request);
            if ($pow_response) {
                return $pow_response;
            }
            $timeout_response = self::chat_timeout_response($result, (string) ((($options["tenant_settings"] ?? [])["response_language"] ?? "it")));
            if ($timeout_response) {
                return $timeout_response;
            }
            return $this->api_error_response($result);
        }
        if (!$prova) {
            $this->queue_analytics($tenant_id, [
                "kind" => "conversation",
                "data" => [
                    "source" => "wordpress",
                    "direction" => "outbound",
                ],
            ]);
        }
        // Visitors get what the stream would have shown them; an admin's Prova
        // also gets the raw citations and tool rounds, never the model or usage.
        $response = new WP_REST_Response($prova ? AlphaRecall_Chat::prova_chat_reply($result) : AlphaRecall_Chat::public_chat_reply($result));
        $response->header("Cache-Control", "private, no-store");
        return $response;
    }

    /**
     * POST /chat/cancel {turn_id, shown_chars?}: stop the visitor's running question.
     *
     * A browser that aborts /chat or the stream gives the API no sign through
     * this proxy (it is still waiting on the API), so the widget names the turn
     * it gave the question. The API checks it is this visitor's. Best effort:
     * the visitor has already moved on, so any failure is a quiet 202.
     */
    public function chat_cancel(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if (!$this->enforce_public_rate_limit($request, "chat_cancel")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $body = self::json_body($request);
        $turn_id = AlphaRecall_Chat::normalize_turn_id($body["turn_id"] ?? null);
        if ($turn_id === "") {
            return new WP_REST_Response(["error" => "Invalid turn."], 422);
        }
        $payload = ["turn_id" => $turn_id];
        if (isset($body["shown_chars"]) && is_numeric($body["shown_chars"])) {
            $payload["shown_chars"] = max(0, min(1000000, (int) $body["shown_chars"]));
        }
        $client = AlphaRecall_Client::get_instance();
        $tenant_key = $client->get_tenant_key();
        if (!$tenant_key) {
            return new WP_REST_Response(["cancelled" => false], 202);
        }
        $headers = [
            "X-Tenant-Key" => $tenant_key,
            "X-AlphaRecall-Client-IP" => self::client_ip(),
        ];
        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        if ($visitor_token !== "") {
            $headers["X-Visitor-Token"] = $visitor_token;
        }
        $result = $client->raw_request("POST", "/inference/{$tenant_id}/cancel", $payload, $headers, 10);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["cancelled" => false], 202);
        }
        return new WP_REST_Response(["cancelled" => !empty($result["cancelled"])]);
    }

    private function normalize_chat_payload(array $payload): array
    {
        $input = [];
        if (isset($payload["input"]) && is_array($payload["input"])) {
            $input = (array) $payload["input"];
        }
        if (!$input) {
            $message = "";
            foreach (["message", "text", "query"] as $key) {
                $value = $payload[$key] ?? null;
                if (is_string($value) && trim($value) !== "") {
                    $message = trim($value);
                    break;
                }
            }
            if ($message !== "") {
                $input = ["text" => $message];
            }
        }

        $normalized = [
            // A visitor's turn is always the chat workflow, whatever the browser asks for.
            "workflow" => "chat",
            "input" => $input,
        ];

        if (isset($payload["history"]) && is_array($payload["history"])) {
            // Same clamp as the streaming proxy: only user/assistant turns with
            // string content reach the model (see AlphaRecall_Chat::sanitize_chat_history).
            $normalized["history"] = AlphaRecall_Chat::sanitize_chat_history($payload["history"]);
        }
        if (isset($payload["conversation_id"])) {
            $conversation_id = (int) $payload["conversation_id"];
            if ($conversation_id > 0) {
                $normalized["conversation_id"] = $conversation_id;
            }
        }
        if (isset($payload["tools"]) && is_array($payload["tools"])) {
            $normalized["tools"] = AlphaRecall_Chat::normalize_requested_tools($payload["tools"]);
        }
        $turn_id = AlphaRecall_Chat::normalize_turn_id($payload["turn_id"] ?? null);
        if ($turn_id !== "") {
            // The id /chat/cancel names when the visitor stops this question.
            $normalized["turn_id"] = $turn_id;
        }
        // How the message was typed, for the spam shield, as on the streaming proxy.
        $signals = AlphaRecall_Chat::client_signals($payload["client_signals"] ?? null);
        if ($signals !== null) {
            $normalized["client_signals"] = $signals;
        }

        return $normalized;
    }

    private function build_commerce_summary(): array
    {
        if (!class_exists("WooCommerce")) {
            return ["enabled" => false];
        }
        $statuses = ["wc-processing", "wc-completed"];
        $timezone = wp_timezone();
        $since = (new DateTime("now", $timezone))->modify("-30 days")->format("Y-m-d H:i:s");
        $count_orders = function (array $args): int {
            $args["limit"] = 1;
            $args["paginate"] = true;
            $args["return"] = "ids";
            $result = wc_get_orders($args);
            if (is_array($result) && isset($result["total"])) {
                return (int) $result["total"];
            }
            if (is_object($result) && isset($result->total)) {
                return (int) $result->total;
            }
            if (is_array($result)) {
                return count($result);
            }
            return 0;
        };
        $orders_total = $count_orders([
            "status" => $statuses,
        ]);
        $orders_recent = $count_orders([
            "status" => $statuses,
            "date_created" => ">=" . $since,
        ]);
        return [
            "enabled" => true,
            "orders_total" => $orders_total,
            "orders_last_30d" => $orders_recent,
            "currency" => get_woocommerce_currency_symbol(),
        ];
    }

    public function quota(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->quota_check($tenant_id);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        return new WP_REST_Response($result);
    }

    public function billing_checkout(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $body = self::json_body($request);
        $payload = [
            "plan" => sanitize_key($body["plan"] ?? ""),
            "billing_interval" => sanitize_key($body["billing_interval"] ?? "month"),
            "request_id" => sanitize_text_field($body["request_id"] ?? wp_generate_uuid4()),
            "success_url" => admin_url('admin.php?page=alpharecall-upgrade&billing=success&checkout_id={CHECKOUT_ID}'),
        ];
        // A first plan's checkout needs the approval of the e-mail code (app/purchase_approval.py).
        $approval = $body["purchase_approval_id"] ?? null;
        if (is_int($approval) || (is_string($approval) && ctype_digit($approval))) {
            $approval = (int) $approval;
            if ($approval > 0) {
                $payload["purchase_approval_id"] = $approval;
            }
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->billing_checkout($tenant_id, $payload);
        if (is_wp_error($result)) {
            return $this->purchase_code_error($result) ?? $this->billing_request_error($result);
        }
        // Clear license tier + plan-feature caches so UI/widget reflect the upgrade after checkout
        delete_transient("alpharecall_license_tier");
        delete_transient("alpharecall_plan_features");
        $response = new WP_REST_Response($result);
        $response->header("Cache-Control", "no-store");
        return $response;
    }

    /**
     * POST /billing/purchase-code: the 6-digit code that confirms an e-mail address before the
     * first plan's checkout. The address is the one the administrator confirmed on the Piano page
     * (prefilled with their WordPress e-mail); the evidence beside it (IP, browser, WordPress user,
     * Terms version) is read here, never taken from the browser, as for the Terms acceptance.
     */
    public function billing_purchase_code(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $body = self::json_body($request);
        $locale = function_exists("get_user_locale") ? (string) get_user_locale() : "it_IT";
        $payload = [
            "email" => self::purchase_email($body["email"] ?? ""),
            "plan" => sanitize_key((string) ($body["plan"] ?? "")),
            "billing_interval" => sanitize_key((string) ($body["billing_interval"] ?? "month")),
            "language" => str_starts_with($locale, "en") ? "en" : "it",
        ] + $this->purchase_evidence();
        $result = AlphaRecall_Client::get_instance()->billing_purchase_code($tenant_id, $payload);
        return $this->purchase_code_response($result);
    }

    /** POST /billing/purchase-code/verify: the code typed; the API answers the approval's id. */
    public function billing_purchase_code_verify(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $body = self::json_body($request);
        $code = preg_replace('/\D+/', "", (string) (is_scalar($body["code"] ?? null) ? $body["code"] : ""));
        $payload = [
            "email" => self::purchase_email($body["email"] ?? ""),
            "code" => substr((string) $code, 0, 12),
        ] + $this->purchase_evidence();
        $result = AlphaRecall_Client::get_instance()->billing_purchase_code_verify($tenant_id, $payload);
        return $this->purchase_code_response($result);
    }

    /** The address as typed (trimmed, bounded): the API checks it letter for letter, never after sanitize_email(). */
    private static function purchase_email(mixed $value): string
    {
        $text = is_scalar($value) ? trim(sanitize_text_field((string) $value)) : "";
        return mb_substr($text, 0, 320);
    }

    /** Who is buying and from where, as the Terms acceptance records it (AlphaRecall_Connect). */
    private function purchase_evidence(): array
    {
        $user = wp_get_current_user();
        $ip = self::forwarded_client_ip();
        $terms = class_exists("AlphaRecall_Connect") ? AlphaRecall_Connect::terms_record() : null;
        $terms_version = is_array($terms) && is_string($terms["version"] ?? null) && $terms["version"] !== ""
            ? $terms["version"]
            : (class_exists("AlphaRecall_Connect") ? AlphaRecall_Connect::TERMS_VERSION : null);
        $email = (string) ($user->user_email ?? "");
        return [
            "ip_address" => $ip !== "" ? $ip : null,
            "user_agent" => mb_substr(sanitize_text_field(wp_unslash((string) ($_SERVER["HTTP_USER_AGENT"] ?? ""))), 0, 512),
            "wp_user_id" => (int) ($user->ID ?? 0),
            "wp_user_email" => $email !== "" && strlen($email) <= 320 ? $email : null,
            "wp_user_name" => mb_substr((string) ($user->display_name ?? ""), 0, 255),
            "terms_version" => is_string($terms_version) && preg_match('/^[A-Za-z0-9._-]{1,32}$/', $terms_version) === 1 ? $terms_version : null,
            "plugin_version" => defined("ALPHARECALL_PLUGIN_VERSION") ? (string) ALPHARECALL_PLUGIN_VERSION : null,
        ];
    }

    private function purchase_code_response(array|WP_Error $result): WP_REST_Response
    {
        if (is_wp_error($result)) {
            return $this->purchase_code_error($result) ?? $this->api_error_response($result);
        }
        $response = new WP_REST_Response($result);
        $response->header("Cache-Control", "no-store");
        return $response;
    }

    /**
     * A refusal of the e-mail code flow, with its status, its code and the API's Italian sentence
     * (and the tries left of a wrong code): the Piano page shows each one in the dialog. Null for
     * any other error, which keeps the generic answer.
     */
    private function purchase_code_error(WP_Error $error): ?WP_REST_Response
    {
        $data = $error->get_error_data();
        $data = is_array($data) ? $data : [];
        $code = (string) ($data["code"] ?? "");
        $status = (int) ($data["status"] ?? 0);
        if (!in_array($code, self::PURCHASE_CODE_CODES, true) || $status < 400 || $status > 499) {
            return null;
        }
        $upstream = is_array($data["response"] ?? null) ? $data["response"] : [];
        $answer = ["error" => $error->get_error_message(), "code" => $code];
        if (isset($upstream["tries_left"]) && is_int($upstream["tries_left"])) {
            $answer["tries_left"] = max(0, min(5, $upstream["tries_left"]));
        }
        $response = new WP_REST_Response($answer, $status);
        $response->header("Cache-Control", "no-store");
        return $response;
    }

    /**
     * api_error_response() for a request that carries a request_id. A 409 that used the ID up is
     * marked with its code (app/billing_routes.py REQUEST_SPENT_CODE): the Piano page then drops
     * the ID, else every later try would get the same 409. An API that sends no code yet is read
     * by its text.
     */
    private function billing_request_error(WP_Error $error): WP_REST_Response
    {
        $response = $this->api_error_response($error);
        $data = $error->get_error_data();
        $data = is_array($data) ? $data : [];
        if ((int) ($data["status"] ?? 0) === 409 && (($data["code"] ?? "") === self::BILLING_REQUEST_SPENT
            || preg_match('/no longer open|start a new request|refresh billing status|different operation/i', $error->get_error_message()) === 1)) {
            $response->data["code"] = self::BILLING_REQUEST_SPENT;
        }
        return $response;
    }

    public function billing_checkout_status(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $body = self::json_body($request);
        $result = AlphaRecall_Client::get_instance()->billing_checkout_status($tenant_id, [
            "checkout_id" => sanitize_text_field($body["checkout_id"] ?? ""),
        ]);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        if (!empty($result["confirmed"])) {
            delete_transient("alpharecall_license_tier");
            delete_transient("alpharecall_plan_features");
        }
        $response = new WP_REST_Response($result);
        $response->header("Cache-Control", "no-store");
        return $response;
    }

    public function billing_plans(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $cache_key = "alpharecall_billing_plans";
        $cached = get_transient($cache_key);
        if (is_array($cached)) {
            return new WP_REST_Response($cached);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->billing_plans($tenant_id);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        // "incomplete": Polar could not be asked about every plan just now, so the next visit asks again.
        if (empty($result["incomplete"])) {
            set_transient($cache_key, $result, 5 * MINUTE_IN_SECONDS);
        }
        return new WP_REST_Response($result);
    }

    public function billing_portal(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->billing_portal($tenant_id, $payload);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        $response = new WP_REST_Response($result);
        $response->header("Cache-Control", "no-store");
        return $response;
    }

    public function billing_cancel(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $payload = self::json_body($request);
        $client = AlphaRecall_Client::get_instance();
        $result = $client->billing_cancel($tenant_id, $payload);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        // Clear license tier + plan-feature caches so UI/widget reflect the change immediately
        delete_transient("alpharecall_license_tier");
        delete_transient("alpharecall_plan_features");
        return new WP_REST_Response($result);
    }

    public function billing_subscription(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->billing_subscription($tenant_id);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        return new WP_REST_Response($result);
    }

    public function billing_change_plan(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $body = self::json_body($request);
        $payload = [
            "plan" => sanitize_key($body["plan"] ?? ""),
            "billing_interval" => sanitize_key($body["billing_interval"] ?? "month"),
            "request_id" => sanitize_text_field($body["request_id"] ?? wp_generate_uuid4()),
        ];
        $client = AlphaRecall_Client::get_instance();
        $result = $client->billing_change_plan($tenant_id, $payload);
        if (is_wp_error($result)) {
            return $this->billing_request_error($result);
        }
        // Clear license tier + plan-feature caches so UI/widget reflect the change immediately
        delete_transient("alpharecall_license_tier");
        delete_transient("alpharecall_plan_features");
        return new WP_REST_Response($result);
    }

    public function billing_reactivate(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->billing_reactivate($tenant_id);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        // Clear license tier + plan-feature caches so UI/widget reflect the change immediately
        delete_transient("alpharecall_license_tier");
        delete_transient("alpharecall_plan_features");
        return new WP_REST_Response($result);
    }

    public function billing_orders(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->billing_orders($tenant_id);
        if (is_wp_error($result)) {
            return $this->api_error_response($result);
        }
        return new WP_REST_Response($result);
    }

    public function license_refresh(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $domain = $options["tenant_domain"] ?? "";
        if (!$domain || empty($options["tenant_id"])) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $allowed_tiers = ["free", "pro", "business", "enterprise"];
        try {
            $client = AlphaRecall_Client::get_instance();
            $tenant_info = $client->resolve_tenant($domain);
            if (!is_wp_error($tenant_info) && is_array($tenant_info)) {
                // Refresh the widget plan-features cache from the same payload
                delete_transient("alpharecall_plan_features");
                AlphaRecall_Client::cache_plan_features($tenant_info);
                $tier = AlphaRecall_Client::effective_license_tier($tenant_info);
                if ($tier !== null && in_array($tier, $allowed_tiers, true)) {
                    delete_transient("alpharecall_license_tier");
                    set_transient("alpharecall_license_tier", $tier, AlphaRecall_Client::license_tier_ttl($tenant_info, HOUR_IN_SECONDS));
                    return new WP_REST_Response(["tier" => $tier]);
                }
            }
        } catch (\Throwable $e) {
            // API unreachable — keep existing transient rather than poisoning cache with "free"
        }
        // Return current cached tier (or "free" if no cache exists)
        $current = get_transient("alpharecall_license_tier");
        return new WP_REST_Response(["tier" => $current ?: "free"]);
    }

    /** The consent purposes the API records (keep equal to app/consent.py CONSENT_PURPOSES). */
    private const CONSENT_PURPOSES = [
        "chat_processing", "contact_data", "recruiting", "marketing", "notifications", "advertising",
    ];

    public function visitor_register(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        if (!$this->enforce_public_rate_limit($request, "visitor_register")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $body = self::json_body($request);
        $data = [
            // sanitize_email() calls strlen() first: an array ({"email": ["a"]})
            // was a TypeError and a 500 on this public route.
            "email" => sanitize_email(is_string($body["email"] ?? null) ? $body["email"] : ""),
            "display_name" => sanitize_text_field($body["display_name"] ?? ""),
            "notification_consent" => !empty($body["notification_consent"]),
            "anonymous" => !empty($body["anonymous"]),
        ];
        if (isset($body["consent_purposes"]) && is_array($body["consent_purposes"])) {
            // Only the purposes the API records (app/consent.py CONSENT_PURPOSES): each one is a
            // consent row, and this route is public (security review S014).
            $data["consent_purposes"] = [];
            foreach ($body["consent_purposes"] as $purpose => $granted) {
                $key = sanitize_key((string) $purpose);
                if (in_array($key, self::CONSENT_PURPOSES, true)) {
                    $data["consent_purposes"][$key] = (bool) $granted;
                }
            }
        }
        if (!empty($body["policy_version"])) {
            $data["policy_version"] = sanitize_text_field((string) $body["policy_version"]);
        }
        if (!empty($body["policy_text_hash"])) {
            $data["policy_text_hash"] = sanitize_text_field((string) $body["policy_text_hash"]);
        }
        if (!empty($body["wp_user_id"])) {
            // Verify wp_user_id matches the actual WordPress session to prevent spoofing
            if (!is_user_logged_in() || get_current_user_id() !== (int) $body["wp_user_id"]) {
                return new WP_REST_Response(["error" => "Invalid user identity"], 403);
            }
            $data["wp_user_id"] = absint($body["wp_user_id"]);
        }
        // Forward the caller's own visitor token when it sends one: the backend
        // needs it to tell a returning visitor from someone who merely typed
        // the same email address. The chat widget sends it when it asks for the
        // details of a visitor it already has; empty, the backend starts a new
        // session.
        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        $extra_headers = [];
        $device_id = $this->device_id_header($request);
        if ($device_id !== "") {
            $extra_headers["X-AlphaRecall-Device-Id"] = $device_id;
        }
        $pow = $this->pow_header($request);
        if ($pow !== "") {
            $extra_headers["X-AlphaRecall-PoW"] = $pow;
        }
        // Without it every visitor of the site is the web server's one address to the API's
        // IP rules, register limits and consent proof.
        $extra_headers["X-AlphaRecall-Client-IP"] = self::client_ip();
        // The actor headers come from AlphaRecall_Client::tenant_headers(): a verified
        // admin (cookie + REST nonce + manage_options) is exempt from the bot
        // shield's challenge, anyone else is a "viewer".
        // X-AlphaRecall-Test (Prova only): the API opens a test session.
        $extra_headers = array_merge($extra_headers, $this->shield_headers($request, false), $this->prova_test_headers($request));
        $client = AlphaRecall_Client::get_instance();
        $result = $client->register_visitor($tenant_id, $data, $visitor_token, $extra_headers);
        if (is_wp_error($result)) {
            $pow_response = $this->relay_pow_challenge($result, $request);
            if ($pow_response) {
                return $pow_response;
            }
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function visitor_consent_decision(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }

        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        if ($visitor_token === "") {
            return new WP_REST_Response(["error" => "Visitor token is required."], 400);
        }
        if (!$this->enforce_public_rate_limit($request, "consent_decision")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }

        $body = self::json_body($request);
        $action_id = trim((string) ($body["action_id"] ?? ""));
        $decision = (string) ($body["decision"] ?? "");
        if (!preg_match('/^[A-Za-z0-9_-]{16,64}$/', $action_id)) {
            return new WP_REST_Response(["error" => "Invalid action ID."], 400);
        }
        if (!in_array($decision, ["accept", "decline"], true)) {
            return new WP_REST_Response(["error" => "Invalid consent decision."], 400);
        }

        $result = AlphaRecall_Client::get_instance()->consent_decision(
            $tenant_id,
            $visitor_token,
            $action_id,
            $decision,
            self::client_ip()
        );
        if (is_wp_error($result)) {
            return new WP_REST_Response(
                ["error" => $result->get_error_message()],
                $this->upstream_status($result)
            );
        }
        return new WP_REST_Response($result);
    }

    public function list_visitors(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $params = [
            "limit" => max(1, min(1000, absint($request->get_param("limit")) ?: 50)),
            "offset" => absint($request->get_param("offset")),
        ];
        if ($request->get_param("search")) {
            $params["search"] = sanitize_text_field($request->get_param("search"));
        }
        // Contatti asks only for the people who wrote (at least one chat).
        if (rest_sanitize_boolean($request->get_param("has_chats"))) {
            $params["has_chats"] = "true";
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_visitors($tenant_id, $params);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($this->redact_visitor_tokens($result));
    }

    /** Keep visitor bearer credentials out of every management response. */
    private function redact_visitor_tokens(mixed $result): mixed
    {
        if (!is_array($result)) {
            return $result;
        }
        unset($result["visitor_token"]);
        if (isset($result["items"]) && is_array($result["items"])) {
            foreach ($result["items"] as $index => $item) {
                if (is_array($item)) {
                    unset($item["visitor_token"]);
                    $result["items"][$index] = $item;
                }
            }
        }
        return $result;
    }

    public function list_wp_roles(?WP_REST_Request $request = null): WP_REST_Response
    {
        $wp_roles = wp_roles();
        $roles = [];
        foreach ($wp_roles->roles as $slug => $details) {
            if ($slug === "administrator" && (!$request || $request->get_param("include_administrator") !== "1")) continue;
            $roles[] = [
                "slug" => $slug,
                "name" => translate_user_role($details["name"]),
            ];
        }
        return new WP_REST_Response($roles);
    }

    public function get_my_support_profile(): WP_REST_Response
    {
        $user_id = get_current_user_id();
        $profile_id = (int) get_user_meta($user_id, "alpharecall_support_profile_id", true);
        if (!$profile_id) {
            return new WP_REST_Response(["error" => "No linked profile"], 404);
        }
        // Fetch from backend
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Not configured"], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->get_support_profile($tenant_id, $profile_id);
        if (is_wp_error($result)) {
            if ($result->get_error_code() !== "support_profile_not_found") {
                // The API did not answer: keep the link, or the next call would
                // create a second profile for this person.
                return new WP_REST_Response(["error" => "Profile unavailable"], 502);
            }
            // The profile was deleted on the backend: clear the link.
            delete_user_meta($user_id, "alpharecall_support_profile_id");
            return new WP_REST_Response(["error" => "Profile not found"], 404);
        }
        return new WP_REST_Response($result);
    }

    public function create_my_support_profile(WP_REST_Request $request): WP_REST_Response
    {
        $user = wp_get_current_user();
        $user_id = $user->ID;

        // Check if already linked
        $existing_id = (int) get_user_meta($user_id, "alpharecall_support_profile_id", true);
        if ($existing_id) {
            $options = AlphaRecall_Settings::get_options();
            $tenant_id = (int) ($options["tenant_id"] ?? 0);
            $client = AlphaRecall_Client::get_instance();
            $existing = $client->get_support_profile($tenant_id, $existing_id);
            if (!is_wp_error($existing)) {
                return new WP_REST_Response($existing);
            }
            if ($existing->get_error_code() !== "support_profile_not_found") {
                return new WP_REST_Response(["error" => "Profile unavailable"], 502);
            }
            delete_user_meta($user_id, "alpharecall_support_profile_id");
        }

        // Atomic lock to prevent concurrent auto-create race
        $lock_key = "alpharecall_lock_profile_create_{$user_id}";
        if (!self::acquire_lock($lock_key, 30)) {
            // Another request is creating — wait briefly and re-check
            usleep(500000);
            $existing_id = (int) get_user_meta($user_id, "alpharecall_support_profile_id", true);
            if ($existing_id) {
                $options = AlphaRecall_Settings::get_options();
                $tenant_id = (int) ($options["tenant_id"] ?? 0);
                $client = AlphaRecall_Client::get_instance();
                $existing = $client->get_support_profile($tenant_id, $existing_id);
                if (!is_wp_error($existing)) {
                    return new WP_REST_Response($existing);
                }
            }
            return new WP_REST_Response(["error" => "Profile creation in progress, try again"], 409);
        }

        try {
            $options = AlphaRecall_Settings::get_options();
            $tenant_id = (int) ($options["tenant_id"] ?? 0);
            if (!$tenant_id) {
                return new WP_REST_Response(["error" => "Not configured"], 400);
            }

            // Visitors see this profile: a name that is never the login or the
            // e-mail, and no Gravatar (its URL carries a hash of the e-mail).
            // The admin can add a photo in Team e accessi.
            $public_name = AlphaRecall_Support_Role::public_name($user);
            $data = [
                "name" => $public_name !== "" ? $public_name : "Assistenza",
                "title" => "",
            ];

            // The API applies the plan's profile limit (403 support_profile_limit).
            $client = AlphaRecall_Client::get_instance();
            $result = $client->create_support_profile($tenant_id, $data);

            if (is_wp_error($result)) {
                return $this->support_profile_error($result);
            }

            // Store the profile ID in user meta (inside lock so concurrent request sees it)
            if (!empty($result["id"])) {
                update_user_meta($user_id, "alpharecall_support_profile_id", (int) $result["id"]);
            }

            return new WP_REST_Response($result, 201);
        } finally {
            self::release_lock($lock_key);
        }
    }

    /* ---------- Team di supporto (AlphaRecall_Support_Role) ---------- */

    private function support_team_error(WP_Error $error): WP_REST_Response
    {
        $data = (array) $error->get_error_data();
        $body = ["error" => $error->get_error_message(), "code" => $error->get_error_code()];
        if (!empty($data["user_id"])) {
            $body["user_id"] = (int) $data["user_id"];
        }
        return new WP_REST_Response($body, (int) ($data["status"] ?? 400));
    }

    public function list_support_team(): WP_REST_Response
    {
        $response = new WP_REST_Response(["members" => AlphaRecall_Support_Role::members()]);
        $response->header("Cache-Control", "private, no-store");
        return $response;
    }

    public function search_support_team_candidates(WP_REST_Request $request): WP_REST_Response
    {
        $term = sanitize_text_field((string) ($request->get_param("q") ?? ""));
        return new WP_REST_Response(["users" => AlphaRecall_Support_Role::search($term)]);
    }

    public function add_support_team_member(WP_REST_Request $request): WP_REST_Response
    {
        $body = self::json_body($request);
        $result = AlphaRecall_Support_Role::add(absint($body["user_id"] ?? 0));
        return is_wp_error($result) ? $this->support_team_error($result) : new WP_REST_Response($result, 201);
    }

    public function invite_support_team_member(WP_REST_Request $request): WP_REST_Response
    {
        $body = self::json_body($request);
        $email = is_scalar($body["email"] ?? null) ? (string) $body["email"] : "";
        $name = is_scalar($body["name"] ?? null) ? (string) $body["name"] : "";
        $result = AlphaRecall_Support_Role::invite($email, $name);
        return is_wp_error($result) ? $this->support_team_error($result) : new WP_REST_Response($result, 201);
    }

    public function remove_support_team_member(WP_REST_Request $request): WP_REST_Response
    {
        $result = AlphaRecall_Support_Role::remove(absint($request["id"] ?? 0));
        return is_wp_error($result) ? $this->support_team_error($result) : new WP_REST_Response(["ok" => true]);
    }

    public function rate_chat_message(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $message_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || $message_id <= 0) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        if ($visitor_token === "") {
            return new WP_REST_Response(["error" => "Visitor token is required."], 403);
        }
        if (!$this->enforce_public_rate_limit($request, "message_rating")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $body = self::json_body($request);
        $rating = $body["rating"] ?? null;
        if ($rating !== null && !in_array($rating, ["up", "down"], true)) {
            return new WP_REST_Response(["error" => "Invalid rating."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->rate_chat_message(
            $tenant_id,
            $visitor_token,
            $message_id,
            $rating,
            self::client_ip()
        );
        if (is_wp_error($result)) {
            return new WP_REST_Response(
                ["error" => $result->get_error_message()],
                $this->upstream_status($result)
            );
        }
        return new WP_REST_Response($result);
    }

    /** The widget's "Valuta la conversazione" sheet: stored directly, not through the assistant. */
    public function submit_visitor_feedback(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        if ($visitor_token === "") {
            return new WP_REST_Response(["error" => "Visitor token is required."], 403);
        }
        if (!$this->enforce_public_rate_limit($request, "visitor_feedback")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $body = self::json_body($request);
        $rating = $body["rating"] ?? null;
        if ($rating !== null && (!is_int($rating) || $rating < 1 || $rating > 5)) {
            return new WP_REST_Response(["error" => "Invalid rating."], 400);
        }
        $comment = is_string($body["comment"] ?? null) ? trim($body["comment"]) : "";
        if ($comment === "" || mb_strlen($comment) > 2000) {
            return new WP_REST_Response(["error" => "Invalid comment."], 400);
        }
        $payload = ["rating" => $rating, "comment" => $comment];
        $conversation_id = (int) ($body["conversation_id"] ?? 0);
        if ($conversation_id > 0) {
            $payload["conversation_id"] = $conversation_id;
        }
        $key = is_string($body["idempotency_key"] ?? null) ? $body["idempotency_key"] : "";
        if ($key !== "") {
            if (strlen($key) > 64) {
                return new WP_REST_Response(["error" => "Invalid idempotency key."], 400);
            }
            $payload["idempotency_key"] = $key;
        }
        $result = AlphaRecall_Client::get_instance()->submit_visitor_feedback(
            $tenant_id,
            $visitor_token,
            $payload,
            self::client_ip()
        );
        if (is_wp_error($result)) {
            $status = $this->upstream_status($result);
            $error = ["error" => $result->get_error_message()];
            // The plan has no feedback tool: retrying can never succeed.
            if ($status === 403 && stripos($error["error"], "license") !== false) {
                $error["code"] = "plan_required";
            }
            return new WP_REST_Response($error, $status);
        }
        return new WP_REST_Response($result);
    }

    /**
     * The visitor's answer to the satisfaction question shown after a resolved case: a vote
     * from 1 to 5, a comment, or both. The API checks that the conversation is this visitor's.
     */
    public function visitor_csat(WP_REST_Request $request): WP_REST_Response
    {
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        if ($visitor_token === "") {
            return new WP_REST_Response(["error" => "Visitor token is required."], 403);
        }
        if (!$this->enforce_public_rate_limit($request, "csat")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $body = self::json_body($request);
        $thread_id = absint($body["thread_id"] ?? 0);
        if (!$thread_id) {
            return new WP_REST_Response(["error" => "Invalid chat."], 400);
        }
        $payload = [];
        if (array_key_exists("score", $body)) {
            $score = is_int($body["score"]) ? $body["score"] : 0;
            if ($score < 1 || $score > 5) {
                return new WP_REST_Response(["error" => "Invalid score."], 422);
            }
            $payload["score"] = $score;
        }
        if (is_string($body["comment"] ?? null)) {
            if (mb_strlen($body["comment"]) > 2000) {
                return new WP_REST_Response(["error" => "Comment too long."], 422);
            }
            $payload["comment"] = $body["comment"]; // sanitized by json_body(), as below
        }
        if (!$payload) {
            return new WP_REST_Response(["error" => "Nothing to send."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->visitor_thread_post(
            $tenant_id, $visitor_token, $thread_id, "csat", $payload, self::client_ip()
        );
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** Send (with the corrections typed in the card) or cancel a request draft: only the send stores it. */
    public function visitor_handoff_contact(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        if ($visitor_token === "") {
            return new WP_REST_Response(["error" => "Visitor token is required."], 403);
        }
        if (!$this->enforce_public_rate_limit($request, "handoff_contact")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $body = self::json_body($request);
        $thread_id = absint($body["thread_id"] ?? 0);
        if (!$thread_id) {
            return new WP_REST_Response(["error" => "Invalid chat."], 400);
        }
        $payload = [];
        if (is_string($body["email"] ?? null)) {
            if (mb_strlen($body["email"]) > 254) {
                return new WP_REST_Response(["error" => "Invalid email."], 422);
            }
            $payload["email"] = self::single_line($body["email"]);
        } elseif (is_string($body["details"] ?? null)) {
            if (mb_strlen($body["details"]) > 2000) {
                return new WP_REST_Response(["error" => "Details too long."], 422);
            }
            $payload["details"] = $body["details"];
        }
        if (!empty($body["finish"])) {
            $payload["finish"] = true;
        }
        if (!$payload) {
            return new WP_REST_Response(["error" => "Nothing to send."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->visitor_thread_post(
            $tenant_id,
            $visitor_token,
            $thread_id,
            "handoff-contact",
            $payload,
            self::client_ip()
        );
        if (is_wp_error($result)) {
            return new WP_REST_Response(
                ["error" => $result->get_error_message()],
                $this->upstream_status($result)
            );
        }
        return new WP_REST_Response($result);
    }

    public function visitor_presence(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        if ($visitor_token === "") {
            return new WP_REST_Response(["error" => "Visitor token is required."], 403);
        }
        if (!$this->enforce_public_rate_limit($request, "visitor_presence")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $body = self::json_body($request);
        $thread_id = absint($body["thread_id"] ?? 0);
        $state = (string) ($body["state"] ?? "");
        if (!$thread_id || !in_array($state, ["left", "new_chat", "back"], true)) {
            return new WP_REST_Response(["error" => "Invalid request."], 400);
        }
        $result = AlphaRecall_Client::get_instance()->visitor_thread_post(
            $tenant_id,
            $visitor_token,
            $thread_id,
            "presence",
            ["state" => $state],
            self::client_ip()
        );
        if (is_wp_error($result)) {
            return new WP_REST_Response(
                ["error" => $result->get_error_message()],
                $this->upstream_status($result)
            );
        }
        return new WP_REST_Response(null, 204);
    }

    public function visitor_request_draft(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $visitor_token = sanitize_text_field((string) ($request->get_header("X-Visitor-Token") ?? ""));
        if ($visitor_token === "") {
            return new WP_REST_Response(["error" => "Visitor token is required."], 403);
        }
        if (!$this->enforce_public_rate_limit($request, "request_draft")) {
            return new WP_REST_Response(["error" => "Rate limit exceeded."], 429);
        }
        $body = self::json_body($request);
        $draft_id = trim((string) ($body["draft_id"] ?? ""));
        $decision = (string) ($body["decision"] ?? "");
        if (!preg_match('/^[A-Za-z0-9_-]{16,64}$/', $draft_id)) {
            return new WP_REST_Response(["error" => "Invalid draft ID."], 400);
        }
        if (!in_array($decision, ["confirm", "cancel"], true)) {
            return new WP_REST_Response(["error" => "Invalid decision."], 400);
        }
        $payload = ["decision" => $decision];
        if ($decision === "confirm" && is_array($body["fields"] ?? null)) {
            $fields = [];
            foreach (["name", "email", "phone", "subject", "body"] as $key) {
                if (!array_key_exists($key, $body["fields"])) {
                    continue;
                }
                $value = $body["fields"][$key];
                if (!is_string($value) || mb_strlen($value) > 5000) {
                    return new WP_REST_Response(["error" => "Invalid field."], 400);
                }
                $fields[$key] = $key === "body" ? $value : self::single_line($value);
            }
            if ($fields) {
                $payload["fields"] = $fields;
            }
        }
        $result = AlphaRecall_Client::get_instance()->request_draft_decision(
            $tenant_id,
            $visitor_token,
            $draft_id,
            $payload,
            self::client_ip()
        );
        if (is_wp_error($result)) {
            return new WP_REST_Response(
                ["error" => $result->get_error_message()],
                $this->upstream_status($result)
            );
        }
        return new WP_REST_Response($result);
    }

    public function verify_public_request(WP_REST_Request $request): bool|WP_Error
    {
        if (!AlphaRecall_Chat::demo_access_allowed() && !AlphaRecall_Chat::admin_test_allowed()) {
            return new WP_Error("alpharecall_demo_restricted", __("This chat is only available to some WordPress roles.", "alpharecall"), ["status" => 403]);
        }
        if (strlen($request->get_body()) > self::PUBLIC_MAX_BODY_BYTES) {
            return new WP_Error(
                "alpharecall_payload_too_large",
                __("Request body is too large.", "alpharecall"),
                ["status" => 413]
            );
        }
        $origin = esc_url_raw(wp_unslash((string) ($_SERVER["HTTP_ORIGIN"] ?? "")));
        // Do not use wp_get_raw_referer(): WordPress populates it from the
        // request parameter `_wp_http_referer`, which an attacker can forge.
        $referer = esc_url_raw(wp_unslash((string) ($_SERVER["HTTP_REFERER"] ?? "")));
        $options = AlphaRecall_Settings::get_options();
        // This signature is exposed to anonymous widget clients. It is a
        // short-lived anti-abuse capability, not visitor authentication.
        if (!$this->verify_chat_signature($request, (string) ($options["chat_public_token"] ?? ""))) {
            return self::session_refused();
        }
        $fetch_site = strtolower(sanitize_text_field(wp_unslash((string) ($_SERVER["HTTP_SEC_FETCH_SITE"] ?? ""))));
        return self::is_same_origin($origin) || self::is_same_origin($referer) || $fetch_site === "same-origin"
            ? true
            : self::session_refused();
    }

    /** 403, as the chat stream answers: a plain false is a 401 for a guest, and the widget asks for a new session only after a 403. */
    private static function session_refused(): WP_Error
    {
        return new WP_Error("alpharecall_session", __("Your chat session has expired. Please reload the page.", "alpharecall"), ["status" => 403]);
    }

    public function chat_attachment_headers(WP_REST_Request $request, bool $public): array
    {
        $client = AlphaRecall_Client::get_instance();
        $tenant_id = (int) (AlphaRecall_Settings::get_options()["tenant_id"] ?? 0);
        $headers = $public ? ["X-Tenant-Key" => $client->get_tenant_key()] : $client->tenant_headers($tenant_id);
        $headers["Accept"] = "application/json";
        $headers["X-AlphaRecall-Client-IP"] = self::client_ip();
        if ($public) {
            $headers["X-Visitor-Token"] = (string) $request->get_header("X-Visitor-Token");
            $device = $this->device_id_header($request);
            $pow = $this->pow_header($request);
            if ($device !== "") { $headers["X-AlphaRecall-Device-Id"] = $device; }
            if ($pow !== "") { $headers["X-AlphaRecall-PoW"] = $pow; }
        }
        return $headers;
    }

    /**
     * POST /chat-session: the widget's session, asked for when the chat is
     * wanted (src/lib/chat-session.ts), never by a page view. Mints or renews
     * the HttpOnly session cookie and returns the signature bound to it, plus
     * a wp_rest nonce and the user's details for a logged-in user.
     *
     * WordPress drops a cookie-authenticated user from a REST request that
     * carries no wp_rest nonce, and the widget has none yet: it is what this
     * route hands out. So the logged_in cookie is read again here, but only
     * for a request its browser marks as same-origin (Origin header, and
     * Sec-Fetch-Site when sent). That is the check the nonce stands in for:
     * WordPress answers cross-origin REST requests with credentials allowed,
     * so a nonce returned to another site's page would be readable there.
     */
    public function chat_session(WP_REST_Request $request): WP_REST_Response
    {
        $strict = $this->session_request_strictly_same_origin();
        if ($strict && !is_user_logged_in()) {
            $user_id = (int) wp_validate_auth_cookie("", "logged_in");
            if ($user_id > 0) {
                wp_set_current_user($user_id);
            }
        }
        return $this->issue_chat_session($request, "chat_session", $strict && is_user_logged_in());
    }

    /**
     * GET /chat-signature: Assistente > Prova (with the admin's own nonce), and
     * widget code from before 0.2.7 still cached in a browser. Same rules as
     * POST /chat-session; never a nonce.
     */
    public function refresh_chat_signature(WP_REST_Request $request): WP_REST_Response
    {
        return $this->issue_chat_session($request, "chat_signature", null);
    }

    /**
     * @param bool|null $for_user null: the signature only (/chat-signature);
     *                            false: a guest session; true: also the nonce and user.
     */
    private function issue_chat_session(WP_REST_Request $request, string $scope, ?bool $for_user): WP_REST_Response
    {
        // Never stored by a page cache, a proxy or the browser.
        if (!defined("DONOTCACHEPAGE")) { define("DONOTCACHEPAGE", true); } // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedConstantFound -- the shared constant page caches read.
        nocache_headers();
        $reply = static function (array $body, int $status = 200): WP_REST_Response {
            $response = new WP_REST_Response($body, $status);
            $response->header("Cache-Control", "no-store, private");
            return $response;
        };
        // The admin test chat must work whatever the widget's audience is:
        // Test mode with no roles selected hides the widget from everyone,
        // the owner included, but the owner still has to try the assistant.
        $admin_test = AlphaRecall_Chat::admin_test_allowed();
        $config = (array) (AlphaRecall_Settings::get_options()["chat_config"] ?? []);
        if (!$admin_test && (empty($config["enabled"]) || !AlphaRecall_Chat::demo_access_allowed($config))) {
            return $reply(["error" => "This chat is available only to selected WordPress roles."], 403);
        }
        if (!$this->session_request_same_origin()) {
            return $reply(["error" => "Origin not allowed."], 403);
        }
        $held = AlphaRecall_Chat::public_session_cookie();
        $renewal = AlphaRecall_Chat::public_session_cookie_is_issued($held) ? $held : null;
        if (!$this->enforce_public_rate_limit($request, $scope, self::SESSION_RATE_LIMIT_PER_IP, $renewal)) {
            return $reply(["error" => "Rate limit exceeded."], 429);
        }
        $secret = (string) (AlphaRecall_Settings::get_options()["chat_public_token"] ?? "");
        if ($secret === "") {
            return $reply(["error" => "Website not configured."], 503);
        }
        $session = AlphaRecall_Chat::issue_public_session_cookie();
        if ($session === "") {
            return $reply(["error" => "Unable to establish chat session."], 503);
        }
        $body = AlphaRecall_Chat::build_public_signature($secret, null, $session);
        if ($for_user === true) {
            $body["nonce"] = wp_create_nonce("wp_rest");
            $body["user"] = AlphaRecall_Chat::current_user_data();
        } elseif ($for_user === false) {
            $body["user"] = null;
        }
        return $reply($body);
    }

    /**
     * A session request from this site's own pages. A browser's fetch() sends
     * Origin on a POST and Sec-Fetch-Site on every request: either one naming
     * another site refuses it, whatever the Referer says. A browser that sends
     * neither (old, or a privacy extension) is judged by its Referer.
     */
    private function session_request_same_origin(): bool
    {
        $fetch_site = strtolower(sanitize_text_field(wp_unslash((string) ($_SERVER["HTTP_SEC_FETCH_SITE"] ?? ""))));
        if ($fetch_site !== "" && $fetch_site !== "same-origin") {
            return false;
        }
        $origin = trim(wp_unslash((string) ($_SERVER["HTTP_ORIGIN"] ?? "")));
        if ($origin !== "") {
            return self::is_same_origin(esc_url_raw($origin));
        }
        $referer = esc_url_raw(wp_unslash((string) ($_SERVER["HTTP_REFERER"] ?? "")));
        return self::is_same_origin($referer) || $fetch_site === "same-origin";
    }

    /** Same-origin by the Origin header itself: the bar for handing out a nonce. */
    private function session_request_strictly_same_origin(): bool
    {
        $origin = trim(wp_unslash((string) ($_SERVER["HTTP_ORIGIN"] ?? "")));
        return $origin !== "" && $this->session_request_same_origin() && self::is_same_origin(esc_url_raw($origin));
    }

    /** Whether an Origin or Referer value names this site. The chat stream (AlphaRecall_Chat) asks here too. */
    public static function is_same_origin(?string $value): bool
    {
        if (!$value) {
            return false;
        }
        $home = wp_parse_url(home_url());
        $incoming = wp_parse_url($value);
        if (!is_array($home) || !is_array($incoming)) {
            return false;
        }
        $home_scheme = strtolower((string) ($home["scheme"] ?? ""));
        $incoming_scheme = strtolower((string) ($incoming["scheme"] ?? ""));
        $home_host = strtolower(rtrim((string) ($home["host"] ?? ""), "."));
        $incoming_host = strtolower(rtrim((string) ($incoming["host"] ?? ""), "."));
        $default_port = static fn(string $scheme): int => $scheme === "https" ? 443 : 80;
        $home_port = (int) ($home["port"] ?? $default_port($home_scheme));
        $incoming_port = (int) ($incoming["port"] ?? $default_port($incoming_scheme));
        return $home_scheme !== ""
            && hash_equals($home_scheme, $incoming_scheme)
            && hash_equals($home_host, $incoming_host)
            && $home_port === $incoming_port;
    }

    private function verify_chat_signature(WP_REST_Request $request, string $secret): bool
    {
        // The same session-bound check the chat stream performs, so the
        // signature issued with the page is accepted by every public route.
        return AlphaRecall_Chat::public_signature_is_valid(
            $secret,
            (string) ($request->get_header("x-alpharecall-timestamp") ?? ""),
            (string) ($request->get_header("x-alpharecall-signature") ?? "")
        );
    }

    /** The public routes' limit (address, signature, device) for a route registered elsewhere: the attachment bridge. */
    public function public_rate_limit_allows(WP_REST_Request $request, string $scope, ?int $per_ip = null): bool
    {
        return $this->enforce_public_rate_limit($request, $scope, $per_ip);
    }

    /**
     * @param string|null $session a session this site issued, renewed: counted on its
     *                             own bucket, never on the address or the device.
     */
    private function enforce_public_rate_limit(WP_REST_Request $request, string $scope, ?int $per_ip = null, ?string $session = null): bool
    {
        $per_ip = $per_ip ?? self::CHAT_RATE_LIMIT_PER_IP;
        $signature = (string) ($request->get_header("x-alpharecall-signature") ?? "");
        $salt = wp_salt("nonce");
        $poll = $scope === self::POLL_SCOPE;
        $address_only = false;
        if ($session !== null) {
            $buckets = [
                ["alpharecall_rl_sess_" . hash_hmac("sha256", $scope . "|" . $session, $salt), self::SESSION_RENEWALS_PER_SESSION],
            ];
        } else {
            $address = self::client_ip();
            $buckets = [
                ["alpharecall_rl_ip_" . hash_hmac("sha256", $scope . "|" . self::rate_limit_address($address), $salt), self::address_limit($address, $per_ip)],
            ];
            // The visitor's own address is limit enough for a read; one shared behind a proxy is not.
            $address_only = $poll && !self::is_proxy_address($address);
        }
        // A request without a signature (the session routes) has no signature
        // bucket: one key shared by every such visitor would be a site-wide
        // cap that a single client could use up for everyone.
        if ($signature !== "" && !$address_only) {
            $buckets[] = ["alpharecall_rl_sig_" . hash_hmac("sha256", $scope . "|" . $signature, $salt), self::CHAT_RATE_LIMIT_PER_SIG];
        }
        $device_id = $session === null && !$address_only ? $this->device_id_header($request) : "";
        if ($device_id !== "") {
            $buckets[] = [
                "alpharecall_rl_dev_" . hash_hmac("sha256", $scope . "|" . $device_id, $salt),
                $per_ip,
            ];
        }
        // Look at every bucket before counting in any, so a request refused
        // by one bucket does not use up the others.
        foreach ($buckets as [$key, $limit]) {
            if (!$this->rate_limit_check($key, $limit, self::CHAT_RATE_LIMIT_WINDOW, false)) {
                return false;
            }
        }
        foreach ($buckets as [$key, $limit]) {
            if (!$this->rate_limit_check($key, $limit, self::CHAT_RATE_LIMIT_WINDOW, true, !$poll)) {
                return false;
            }
        }
        return true;
    }

    /** The address bucket's limit: a proxy's own address is shared by every visitor (SHARED_ADDRESS_FACTOR). */
    public static function address_limit(string $address, int $per_visitor): int
    {
        return self::is_proxy_address($address) ? $per_visitor * self::SHARED_ADDRESS_FACTOR : $per_visitor;
    }

    /**
     * The address a rate limit counts: an IPv6 address by its /64, which one
     * subscriber usually holds whole and can rotate through freely.
     */
    public static function rate_limit_address(string $ip): string
    {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            return $ip;
        }
        $packed = inet_pton($ip);
        if ($packed === false || strlen($packed) !== 16) {
            return $ip;
        }
        return (string) inet_ntop(substr($packed, 0, 8) . str_repeat("\0", 8)) . "/64";
    }

    private function device_id_header(WP_REST_Request $request): string
    {
        $value = (string) ($request->get_header("x-alpharecall-device-id") ?? "");
        return preg_match('/^[a-f0-9]{32}$/', $value) === 1 ? $value : "";
    }

    /**
     * Headers the API's bot shield reads besides the proof itself.
     *
     * X-AlphaRecall-PoW-Inline: the widget asked for the challenge as a 200;
     * the API logs and counts challenges with inline=1 (card dwfrgnb0q45f).
     * Actor headers (with $actor): the site admin testing the assistant
     * (Addestramento > Prova) is exempt from the challenge (card bl16ii44tolq).
     * They are set only after WordPress verified the logged-in user: REST
     * cookie auth drops the user unless the request carries a valid wp_rest
     * nonce, and AlphaRecall_Chat::admin_test_allowed() checks manage_options. The API
     * trusts them only next to the tenant key, which never leaves this server,
     * so a visitor cannot obtain the exemption by sending them.
     */
    private function shield_headers(WP_REST_Request $request, bool $actor = true): array
    {
        $headers = [];
        if ((string) ($request->get_header("x-alpharecall-pow-inline") ?? "") === "1") {
            $headers["X-AlphaRecall-PoW-Inline"] = "1";
        }
        if ($actor && AlphaRecall_Chat::admin_test_allowed()) {
            $user = wp_get_current_user();
            $headers["X-Actor-Wp-User"] = (string) $user->ID;
            $headers["X-Actor-Email"] = (string) ($user->user_email ?? "");
            $headers["X-Actor-Role"] = current_user_can("manage_options") ? "manage_options" : "alpharecall_admin";
        }
        return $headers;
    }

    /**
     * X-AlphaRecall-Test: 1 for Prova only (owner, 2026-12-11): a logged-in
     * plugin admin sending X-AlphaRecall-Prova (AlphaRecall_Chat::wants_full_chat_reply).
     * The API then opens a test session: hidden from Messaggi, Contatti and the
     * statistics, its tools are dry runs, it still counts in the plan. The API
     * takes the mark only with the tenant key and a verified admin's actor
     * headers; a browser's own X-AlphaRecall-Test is never forwarded.
     */
    private function prova_test_headers(WP_REST_Request $request): array
    {
        return AlphaRecall_Chat::wants_full_chat_reply($request) ? ["X-AlphaRecall-Test" => "1"] : [];
    }

    private function pow_header(WP_REST_Request $request): string
    {
        $value = (string) ($request->get_header("x-alpharecall-pow") ?? "");
        return preg_match('/^[A-Za-z0-9_-]{16,64}\.[0-9]{1,20}$/', $value) === 1 ? $value : "";
    }

    /** The REST routes' limiter: the wait is kept for the Retry-After header (relay_rate_limit). */
    private function rate_limit_check(string $key, int $limit, int $window, bool $count = true, bool $lock = true): bool
    {
        return self::fixed_window_allows($key, $limit, $window, $count, $this->local_retry_after, $lock);
    }

    /**
     * Fixed-window limiter, for the REST routes and the chat stream (AlphaRecall_Chat).
     * A refused attempt is not counted, so retrying through the lockout does not
     * extend it; $retry_after grows to the wait. $count = false only looks.
     * $lock = false saves the lock row's writes: parallel requests may then count as one.
     */
    public static function fixed_window_allows(string $key, int $limit, int $window, bool $count, int &$retry_after, bool $lock = true): bool
    {
        $read = static function () use ($key, $limit, $window, &$retry_after): ?array {
            $now = time();
            $data = get_transient($key);
            if (!is_array($data) || ($now - (int) ($data["start"] ?? 0)) > $window) {
                $data = ["count" => 0, "start" => $now];
            }
            if ((int) $data["count"] >= $limit) {
                // The window resets once more than $window seconds have passed.
                $retry_after = max($retry_after, (int) $data["start"] + $window + 1 - $now, 1);
                return null;
            }
            return $data;
        };
        if (!$count) {
            return $read() !== null;
        }
        $add = static function () use ($read, $key, $window): bool {
            $data = $read();
            if ($data === null) {
                return false;
            }
            $data["count"]++;
            set_transient($key, $data, $window + 5);
            return true;
        };
        if (!$lock) {
            return $add();
        }
        $lock_key = "_alpharecall_rl_lock_" . md5($key);
        // The lock is held for one read and one write: a parallel request of the
        // same bucket (the widget sends several at once, a NAT shares one IP)
        // waits for it instead of being refused with a spurious 429.
        $locked = self::acquire_lock($lock_key, 5);
        for ($attempt = 1; !$locked && $attempt < 5; $attempt++) {
            usleep(20000);
            $locked = self::acquire_lock($lock_key, 5);
        }
        if (!$locked) {
            $retry_after = max($retry_after, 1);
            return false;
        }
        try {
            return $add();
        } finally {
            self::release_lock($lock_key);
        }
    }

    /** admin-ajax fallback: the same relay_rate_limit pass, with its Retry-After sent by header(). */
    private function ajax_relay(WP_REST_Response $response): WP_REST_Response
    {
        $relayed = $this->relay_rate_limit($response);
        $retry_after = $relayed->get_headers()["Retry-After"] ?? null;
        if ($retry_after !== null && !headers_sent()) {
            header("Retry-After: " . $retry_after);
        }
        return $relayed;
    }

    /**
     * rest_post_dispatch: every 429 leaves with a Retry-After and a message the
     * admin can act on, and an API 429 is never reported as a gateway failure.
     * Most handlers answer any upstream error with 502 and "Upstream request
     * failed.", so this runs once on the way out instead of at each call site.
     */
    public function relay_rate_limit($response, $server = null, $request = null)
    {
        if (!($response instanceof WP_HTTP_Response)) {
            return $response;
        }
        if ($request instanceof WP_REST_Request && !str_starts_with((string) $request->get_route(), "/alpharecall/v1/")) {
            return $response;
        }
        $upstream = AlphaRecall_Client::last_upstream();
        $upstream_429 = is_array($upstream) && (int) ($upstream["status"] ?? 0) === 429;
        $status = $response->get_status();
        // A handler that relays the API's 403 itself (upstream_status) still
        // needs the API's code and user-facing detail.
        if (($status >= 500 || $status === 403) && is_array($upstream) && (int) ($upstream["status"] ?? 0) === 403) {
            return $this->relay_forbidden($response, $upstream);
        }
        if ($status >= 500 && $upstream_429) {
            $response->set_status(429);
            $status = 429;
        }
        if ($status !== 429) {
            return $response;
        }
        $headers = array_change_key_case($response->get_headers());
        if (isset($headers["retry-after"])) {
            $retry_after = AlphaRecall_Client::parse_retry_after($headers["retry-after"]);
        } else {
            $retry_after = $this->local_retry_after;
            if ($retry_after <= 0 && $upstream_429) {
                $retry_after = (int) ($upstream["retry_after"] ?? 0);
            }
            $retry_after = $retry_after > 0 ? $retry_after : self::DEFAULT_RETRY_AFTER;
            $response->header("Retry-After", (string) $retry_after);
        }
        // The local limiter answers before any API call, so the API's code and
        // detail only describe this 429 when the local limiter did not refuse.
        $from_api = $this->local_retry_after <= 0 && $upstream_429;
        $response->set_data(self::rate_limit_body(
            $response->get_data(),
            max(1, $retry_after),
            $from_api ? (string) ($upstream["code"] ?? "") : "",
            $from_api ? (string) ($upstream["detail"] ?? "") : ""
        ));
        return $response;
    }

    /**
     * An API 403 (a plan without the Team di supporto, the plan's profile
     * limit, a thread that is not the caller's) stays a 403: many handlers
     * answer any upstream error with 502, which the dashboard would show as a
     * broken connection. The body keeps the handler's own message, which for
     * these handlers is the API's (Italian) detail, unless it was replaced by
     * the generic "Upstream request failed." and the API sent a known code
     * whose detail is meant for the user. The API's code rides along.
     */
    private function relay_forbidden(WP_HTTP_Response $response, array $upstream): WP_HTTP_Response
    {
        $response->set_status(403);
        $code = (string) ($upstream["code"] ?? "");
        $detail = (string) ($upstream["detail"] ?? "");
        $data = $response->get_data();
        if (!is_array($data)) {
            $data = [];
        }
        if ($code !== "") {
            $data["code"] = $code;
            if (in_array($code, self::USER_FACING_403_CODES, true) && $detail !== "") {
                if (array_key_exists("message", $data) && !array_key_exists("error", $data)) {
                    $data["message"] = $detail;
                } else {
                    $data["error"] = $detail;
                }
            }
        }
        $response->set_data($data);
        return $response;
    }

    /**
     * The 429 body in the shape the caller already reads: "error" for this
     * plugin's own responses, "message" for a WP_Error the REST server turned
     * into {code, message, data}. "code" is the stable machine code the client
     * classifies by (RATE_LIMIT_CODES): the API's own code when it sent one,
     * else read from its detail (an older API), else "rate_limited".
     */
    private static function rate_limit_body(mixed $data, int $retry_after, string $code, string $detail): array
    {
        if (!in_array($code, self::RATE_LIMIT_CODES, true)) {
            $code = stripos($detail, "quota") !== false
                ? "quota_exceeded"
                : (preg_match("/rate limit exceeded for ip|global rate limit/i", $detail) === 1 ? "rate_limited_global" : "rate_limited");
        }
        $wait = self::italian_wait($retry_after);
        if ($code === "quota_exceeded") {
            if (stripos($detail, "trial") !== false) {
                $message = "Quota risposte della prova gratuita esaurita: passa a un piano per continuare.";
            } elseif (stripos($detail, "yearly") !== false) {
                $message = "Quota risposte dell'anno esaurita: si rinnova tra {$wait}.";
            } else {
                $message = "Quota risposte del mese esaurita: si rinnova tra {$wait}.";
            }
        } elseif ($code === "rate_limited_global") {
            $message = "Il servizio sta ricevendo troppe richieste, riprova tra {$wait}.";
        } else {
            $message = "Troppe richieste, riprova tra {$wait}.";
        }
        $body = is_array($data) ? $data : [];
        if (array_key_exists("message", $body) && !array_key_exists("error", $body)) {
            $body["message"] = $message;
        } else {
            $body["error"] = $message;
        }
        $body["code"] = $code;
        $body["retry_after"] = $retry_after;
        return $body;
    }

    /** "45 secondi", "3 minuti", "5 ore", "12 giorni": the wait in the largest unit that reads well. */
    public static function italian_wait(int $seconds): string
    {
        $seconds = max(1, $seconds);
        if ($seconds < 90) {
            return $seconds === 1 ? "1 secondo" : "{$seconds} secondi";
        }
        $minutes = (int) ceil($seconds / 60);
        if ($minutes < 90) {
            return "{$minutes} minuti";
        }
        $hours = (int) ceil($seconds / 3600);
        if ($hours < 36) {
            return "{$hours} ore";
        }
        $days = (int) ceil($seconds / 86400);
        return $days === 1 ? "1 giorno" : "{$days} giorni";
    }

    /** forwarded_client_ip(), never empty: what the limiters count and the API is told, by the chat stream too. */
    public static function client_ip(): string
    {
        $ip = self::forwarded_client_ip();
        if ($ip !== "") {
            return $ip;
        }
        $remote = trim(sanitize_text_field(wp_unslash((string) ($_SERVER["REMOTE_ADDR"] ?? ""))));
        return $remote ?: "unknown";
    }

    /**
     * The visitor's address: REMOTE_ADDR, unless that is a proxy. Then
     * X-Forwarded-For is read from the right, past the proxies, and the first
     * other address is the client's: each proxy appends the address it saw,
     * while the leftmost entries are whatever the visitor sent. A hop on
     * Cloudflare's edge answers with CF-Connecting-IP, which Cloudflare writes
     * itself. "" when REMOTE_ADDR is not an address. Shared by the REST routes,
     * the chat stream (AlphaRecall_Chat) and the Terms acceptance
     * (AlphaRecall_Connect).
     *
     * A proxy is an address or range of the alpharecall_trusted_proxies filter
     * and, unless alpharecall_detect_proxies is false (S077: behind a CDN or a
     * load balancer every visitor had the proxy's address and shared one rate
     * limit), a private or loopback address (a proxy of the host's own
     * network) or Cloudflare's edge.
     */
    public static function forwarded_client_ip(): string
    {
        $remote = trim(sanitize_text_field(wp_unslash((string) ($_SERVER["REMOTE_ADDR"] ?? ""))));
        if (!filter_var($remote, FILTER_VALIDATE_IP)) {
            return "";
        }
        $trusted = self::trusted_proxies();
        $detect = self::detect_proxies();
        if (!self::is_proxy_hop($remote, $trusted, $detect)) {
            return $remote;
        }
        // The peer is a proxy: then what each proxy recorded, right to left.
        $forwarded = sanitize_text_field(wp_unslash((string) ($_SERVER["HTTP_X_FORWARDED_FOR"] ?? "")));
        $hops = array_merge([$remote], array_reverse(explode(",", $forwarded)));
        foreach ($hops as $i => $hop) {
            $hop = trim($hop);
            if ($i > 0 && !filter_var($hop, FILTER_VALIDATE_IP)) {
                // A chain a proxy did not write cleanly (or none): keep the peer's own address.
                return $remote;
            }
            if ($detect && self::ip_in_ranges($hop, self::CLOUDFLARE_RANGES)) {
                // The request really passed Cloudflare's edge here, so this header is Cloudflare's.
                $connecting = trim(sanitize_text_field(wp_unslash((string) ($_SERVER["HTTP_CF_CONNECTING_IP"] ?? ""))));
                if (filter_var($connecting, FILTER_VALIDATE_IP)) {
                    return $connecting;
                }
                continue;
            }
            if (!self::is_proxy_hop($hop, $trusted, $detect)) {
                return $hop;
            }
        }
        return $remote;
    }

    /**
     * Whether an address is a proxy's: one the site trusts or, with detection
     * on, a private or loopback address or Cloudflare's edge. A client address
     * that is one means no header got past the proxy, and the address is every
     * visitor's (SHARED_ADDRESS_FACTOR).
     */
    public static function is_proxy_address(string $ip): bool
    {
        return filter_var($ip, FILTER_VALIDATE_IP) !== false
            && self::is_proxy_hop($ip, self::trusted_proxies(), self::detect_proxies());
    }

    private static function is_proxy_hop(string $ip, array $trusted, bool $detect): bool
    {
        return self::ip_in_ranges($ip, $trusted)
            || ($detect && (self::ip_in_ranges($ip, self::INTERNAL_RANGES) || self::ip_in_ranges($ip, self::CLOUDFLARE_RANGES)));
    }

    /** The alpharecall_trusted_proxies filter: addresses or CIDR ranges ("10.0.0.2", "192.0.2.0/24", "2001:db8::/32"). */
    private static function trusted_proxies(): array
    {
        $trusted = apply_filters("alpharecall_trusted_proxies", []);
        return is_array($trusted) ? array_values(array_filter(array_map(static fn($v): string => trim((string) $v), $trusted))) : [];
    }

    /** alpharecall_detect_proxies (default true): private, loopback and Cloudflare peers count as proxies. */
    private static function detect_proxies(): bool
    {
        return (bool) apply_filters("alpharecall_detect_proxies", true);
    }

    /** Whether $ip is one of $ranges (addresses or CIDR ranges, IPv4 or IPv6). */
    public static function ip_in_ranges(string $ip, array $ranges): bool
    {
        $packed = @inet_pton($ip);
        if ($packed === false) {
            return false;
        }
        foreach ($ranges as $range) {
            [$base, $bits] = array_pad(explode("/", (string) $range, 2), 2, null);
            $net = @inet_pton(trim((string) $base));
            if ($net === false || strlen($net) !== strlen($packed)) {
                continue;
            }
            $max = strlen($net) * 8;
            $bits = $bits === null ? $max : (ctype_digit(trim($bits)) ? (int) trim($bits) : -1);
            if ($bits < 0 || $bits > $max) {
                continue;
            }
            $bytes = intdiv($bits, 8);
            if (substr($packed, 0, $bytes) !== substr($net, 0, $bytes)) {
                continue;
            }
            $rest = $bits % 8;
            if ($rest === 0) {
                return true;
            }
            $mask = (0xFF << (8 - $rest)) & 0xFF;
            if ((ord($packed[$bytes]) & $mask) === (ord($net[$bytes]) & $mask)) {
                return true;
            }
        }
        return false;
    }

    private function sanitize_business_profile(array $profile): array
    {
        return [
            "name" => sanitize_text_field((string) ($profile["name"] ?? "")),
            "description" => sanitize_textarea_field((string) ($profile["description"] ?? "")),
            "tone" => sanitize_text_field((string) ($profile["tone"] ?? "")),
            "policies" => sanitize_textarea_field((string) ($profile["policies"] ?? "")),
            "faqs" => sanitize_textarea_field((string) ($profile["faqs"] ?? "")),
            "contact" => sanitize_text_field((string) ($profile["contact"] ?? "")),
        ];
    }

    private function api_error_response(WP_Error $error, int $fallback_status = 502): WP_REST_Response
    {
        $data = $error->get_error_data();
        if (!is_array($data)) {
            $data = [];
        }
        $status = (int) ($data["status"] ?? $fallback_status);
        if ($status < 400 || $status > 599) {
            $status = $fallback_status;
        }

        // Upstream details can reveal internal routes, tenant identifiers, or
        // authentication state. Keep them in server logs and return a stable
        // client-safe message.
        AlphaRecall_Log::error("AlphaRecall upstream request failed: " . $error->get_error_message());
        $payload = ["error" => __("Upstream request failed.", "alpharecall")];
        if (isset($data["response"]) && is_array($data["response"])) {
            AlphaRecall_Log::error("AlphaRecall upstream error: " . wp_json_encode($data["response"]));
        }
        return new WP_REST_Response($payload, $status);
    }

    /**
     * The wait for an answer is network time, which max_execution_time does
     * not count on Linux; raised for hosts that count wall time, and never
     * lowered (0 is no limit).
     */
    private static function allow_chat_wait(): void
    {
        $limit = (int) ini_get("max_execution_time");
        if ($limit !== 0 && $limit < self::CHAT_TIMEOUT + 30 && function_exists("set_time_limit")) {
            @set_time_limit(self::CHAT_TIMEOUT + 30);
        }
    }

    /**
     * The chat answer did not arrive within CHAT_TIMEOUT: a 504 with a code the
     * admin and the widget classify by, never the generic 502 of a broken
     * gateway. Null for any other failure.
     */
    public static function chat_timeout_response(WP_Error $error, string $lang): ?WP_REST_Response
    {
        if ($error->get_error_code() !== "http_request_failed"
            // "Operation timed out": the answer did not come. A connect or DNS
            // timeout ("Connection timed out", "Resolving timed out") is an
            // unreachable API, not a long answer.
            || preg_match("/Operation timed out/i", $error->get_error_message()) !== 1) {
            return null;
        }
        AlphaRecall_Log::error("AlphaRecall chat answer timed out: " . $error->get_error_message());
        return new WP_REST_Response([
            "error" => $lang === "it"
                ? "L'assistente ci sta mettendo troppo a rispondere. Riprova tra poco."
                : "The assistant is taking too long to answer. Please try again shortly.",
            "code" => "upstream_timeout",
        ], 504);
    }

    /**
     * Pass the API's bot-shield challenge on to the widget. A widget that sends
     * X-AlphaRecall-PoW-Inline: 1 gets it as a 200 marked with
     * X-AlphaRecall-PoW-Challenge: 1, so the browser does not log the expected
     * challenge as a red 428 on every widget open. Both carry
     * X-AlphaRecall-PoW-Required: 1 for monitoring. Nothing is granted: the body
     * is the same challenge without any token or answer, and the retry must
     * carry a solved proof the API verifies. Other callers still get the 428.
     */
    private function relay_pow_challenge(WP_Error $error, ?WP_REST_Request $request = null): ?WP_REST_Response
    {
        $data = $error->get_error_data();
        if (!is_array($data) || (int) ($data["status"] ?? 0) !== 428) {
            return null;
        }
        $detail = $data["response"]["detail"] ?? null;
        if (!is_array($detail)
            || ($detail["error"] ?? "") !== "pow_required"
            || !isset($detail["challenge"])
            || !is_array($detail["challenge"])) {
            return null;
        }
        $options = AlphaRecall_Settings::get_options();
        $lang = (string) ((($options["tenant_settings"] ?? [])["response_language"] ?? "it"));
        $message = $lang === "it"
            ? "Serve un rapido controllo di sicurezza. Riprova tra un attimo."
            : "We need a quick security check. Please try again in a moment.";
        $inline = $request instanceof WP_REST_Request
            && (string) ($request->get_header("x-alpharecall-pow-inline") ?? "") === "1";
        $response = new WP_REST_Response([
            "error" => $message,
            "code" => "pow_required",
            "challenge" => $detail["challenge"],
        ], $inline ? 200 : 428);
        // Status-based monitoring cannot tell the inline 200 from a success:
        // this header marks every challenge, 200 or 428 (card dwfrgnb0q45f).
        $response->header("X-AlphaRecall-PoW-Required", "1");
        if ($inline) {
            $response->header("X-AlphaRecall-PoW-Challenge", "1");
            $response->header("Cache-Control", "no-store, private");
        }
        return $response;
    }

    private function sanitize_tenant_settings(array $tenant_settings, array $current): array
    {
        $defaults = [
            "chatbot_name" => "AlphaRecall",
            "chatbot_role" => "",
            "bot_role" => "",
            "chatbot_tone" => "professionale",
            "response_language" => "it",
            // Zone the dashboard renders timestamps in. Storage is always UTC.
            "timezone" => "Europe/Rome",
            "appointment_require_phone" => false,
            "appointment_alerts_enabled" => true,
            "custom_prompt" => "",
            "helpdesk_enabled" => true,
            "escalation_email" => "",
            "escalation_webhook" => "",
            "allow_handoff" => true,
            "handoff_active" => false,
            "require_visitor_info" => false,
            "privacy_notice_url" => "",
            "privacy_policy_version" => "",
            "auto_register_wp_users" => false,
            // Privacy > Sicurezza: the widget's map tiles (null = the API default,
            // the self-hosted Protomaps archive). class-ar-chat.php reads it.
            "map_tile_provider" => null,
            "bot_shield_mode" => "standard",
            "email_notify_appointments" => false,
            "email_notify_submissions" => false,
            "email_notify_feedback" => false,
            "notification_emails" => "",
            "weekly_report_enabled" => false,
            "weekly_report_recipients" => "",
            "weekly_report_currency" => "EUR",
            "weekly_report_lead_value_cents" => 0,
            "weekly_report_appointment_value_cents" => 0,
            "weekly_report_registration_value_cents" => 0,
            "weekly_report_hourly_cost_cents" => 0,
            "weekly_report_minutes_saved_per_conversation" => 0,
            "business_address" => "",
            "business_phone" => "",
            "business_email" => "",
            "business_hours" => null,
            "business_social_links" => null,
            "business_map_url" => "",
            "followups_enabled" => true,
            "enabled_tools" => null,
            // Written by the API's auto-configuration after the first content
            // sync (app/autoconfig.py). Read-only here: sanitize_tenant_settings_patch()
            // leaves them out so WordPress never pushes a stale copy back. Only the
            // starter questions go through, when the owner removes them in the editor.
            "welcome_message" => "",
            "starter_questions" => null,
            "auto_config" => null,
            "retention_chat_messages_days" => null,
            "retention_analytics_events_days" => null,
            "retention_contact_submissions_days" => null,
            "retention_email_leads_days" => null,
            "retention_appointments_days" => null,
            "retention_feedbacks_days" => null,
            "retention_event_registrations_days" => null,
            // Unlike the others the API default is 30 days; null = no limit.
            "retention_chat_attachments_days" => 30,
            // Read-only: the API's cap on chat messages and attachments.
            "conversation_retention_max_days" => null,
            // Read-only: whether the API's purge applies the other retention days (null: not said).
            "retention_enabled" => null,
        ];
        $base = array_merge($defaults, $current);
        $language = $tenant_settings["response_language"] ?? $base["response_language"];
        if (!in_array($language, ["it", "en-US"], true)) {
            $language = "it";
        }
        // text(), not sanitize_textarea_field(): the links in the owner's instructions keep their "%20".
        $role = AlphaRecall_Sanitize::text(
            (string) ($tenant_settings["chatbot_role"] ?? $tenant_settings["bot_role"] ?? $base["chatbot_role"] ?? $base["bot_role"] ?? "")
        );
        $base_bot_shield_mode = (string) ($current["bot_shield_mode"] ?? "standard");
        if (!in_array($base_bot_shield_mode, ["off", "standard", "strict"], true)) {
            $base_bot_shield_mode = "standard";
        }
        $bot_shield_mode = (string) ($tenant_settings["bot_shield_mode"] ?? $base_bot_shield_mode);
        if (!in_array($bot_shield_mode, ["off", "standard", "strict"], true)) {
            $bot_shield_mode = $base_bot_shield_mode;
        }
        $map_tile_provider = self::sanitize_map_tile_provider($base["map_tile_provider"] ?? null);
        if (array_key_exists("map_tile_provider", $tenant_settings)) {
            $sent = $tenant_settings["map_tile_provider"];
            if ($sent === null || in_array($sent, self::MAP_TILE_PROVIDERS, true)) {
                $map_tile_provider = self::sanitize_map_tile_provider($sent);
            }
        }
        return [
            "chatbot_name" => sanitize_text_field((string) ($tenant_settings["chatbot_name"] ?? $base["chatbot_name"])),
            "chatbot_role" => $role,
            "bot_role" => $role,
            "chatbot_tone" => sanitize_text_field((string) ($tenant_settings["chatbot_tone"] ?? $base["chatbot_tone"])),
            "response_language" => $language,
            "timezone" => self::sanitize_timezone($tenant_settings["timezone"] ?? $base["timezone"] ?? null),
            "appointment_require_phone" => array_key_exists("appointment_require_phone", $tenant_settings)
                ? !empty($tenant_settings["appointment_require_phone"])
                : !empty($base["appointment_require_phone"]),
            "appointment_alerts_enabled" => array_key_exists("appointment_alerts_enabled", $tenant_settings)
                ? !empty($tenant_settings["appointment_alerts_enabled"])
                : !empty($base["appointment_alerts_enabled"]),
            "custom_prompt" => AlphaRecall_Sanitize::text((string) ($tenant_settings["custom_prompt"] ?? $base["custom_prompt"])),
            "helpdesk_enabled" => array_key_exists("helpdesk_enabled", $tenant_settings)
                ? !empty($tenant_settings["helpdesk_enabled"])
                : !empty($base["helpdesk_enabled"]),
            "escalation_email" => sanitize_email((string) ($tenant_settings["escalation_email"] ?? $base["escalation_email"])),
            "escalation_webhook" => esc_url_raw((string) ($tenant_settings["escalation_webhook"] ?? $base["escalation_webhook"])),
            "allow_handoff" => array_key_exists("allow_handoff", $tenant_settings)
                ? !empty($tenant_settings["allow_handoff"])
                : !empty($base["allow_handoff"]),
            "handoff_active" => array_key_exists("handoff_active", $tenant_settings)
                ? !empty($tenant_settings["handoff_active"])
                : !empty($base["handoff_active"]),
            "require_visitor_info" => array_key_exists("require_visitor_info", $tenant_settings)
                ? !empty($tenant_settings["require_visitor_info"])
                : !empty($base["require_visitor_info"]),
            "privacy_notice_url" => esc_url_raw(
                (string) ($tenant_settings["privacy_notice_url"] ?? $base["privacy_notice_url"] ?? ""),
                ["http", "https"]
            ),
            "privacy_policy_version" => mb_substr(
                sanitize_text_field((string) ($tenant_settings["privacy_policy_version"] ?? $base["privacy_policy_version"] ?? "")),
                0,
                32
            ),
            "auto_register_wp_users" => array_key_exists("auto_register_wp_users", $tenant_settings)
                ? !empty($tenant_settings["auto_register_wp_users"])
                : !empty($base["auto_register_wp_users"] ?? false),
            "map_tile_provider" => $map_tile_provider,
            "bot_shield_mode" => $bot_shield_mode,
            "email_notify_appointments" => array_key_exists("email_notify_appointments", $tenant_settings)
                ? !empty($tenant_settings["email_notify_appointments"])
                : !empty($base["email_notify_appointments"]),
            "email_notify_submissions" => array_key_exists("email_notify_submissions", $tenant_settings)
                ? !empty($tenant_settings["email_notify_submissions"])
                : !empty($base["email_notify_submissions"]),
            "email_notify_feedback" => array_key_exists("email_notify_feedback", $tenant_settings)
                ? !empty($tenant_settings["email_notify_feedback"])
                : !empty($base["email_notify_feedback"]),
            "notification_emails" => implode(", ", self::split_email_list(sanitize_text_field((string) ($tenant_settings["notification_emails"] ?? $base["notification_emails"] ?? "")))["emails"]),
            "weekly_report_enabled" => array_key_exists("weekly_report_enabled", $tenant_settings)
                ? !empty($tenant_settings["weekly_report_enabled"])
                : !empty($base["weekly_report_enabled"]),
            "weekly_report_recipients" => sanitize_text_field((string) ($tenant_settings["weekly_report_recipients"] ?? $base["weekly_report_recipients"] ?? "")),
            "weekly_report_currency" => preg_match('/^[A-Z]{3}$/', strtoupper((string) ($tenant_settings["weekly_report_currency"] ?? $base["weekly_report_currency"] ?? "EUR")))
                ? strtoupper((string) ($tenant_settings["weekly_report_currency"] ?? $base["weekly_report_currency"] ?? "EUR"))
                : "EUR",
            "weekly_report_lead_value_cents" => max(0, (int) ($tenant_settings["weekly_report_lead_value_cents"] ?? $base["weekly_report_lead_value_cents"] ?? 0)),
            "weekly_report_appointment_value_cents" => max(0, (int) ($tenant_settings["weekly_report_appointment_value_cents"] ?? $base["weekly_report_appointment_value_cents"] ?? 0)),
            "weekly_report_registration_value_cents" => max(0, (int) ($tenant_settings["weekly_report_registration_value_cents"] ?? $base["weekly_report_registration_value_cents"] ?? 0)),
            "weekly_report_hourly_cost_cents" => max(0, (int) ($tenant_settings["weekly_report_hourly_cost_cents"] ?? $base["weekly_report_hourly_cost_cents"] ?? 0)),
            "weekly_report_minutes_saved_per_conversation" => max(0, min(120, (int) ($tenant_settings["weekly_report_minutes_saved_per_conversation"] ?? $base["weekly_report_minutes_saved_per_conversation"] ?? 0))),
            "business_address" => sanitize_text_field((string) ($tenant_settings["business_address"] ?? $base["business_address"])),
            "business_phone" => sanitize_text_field((string) ($tenant_settings["business_phone"] ?? $base["business_phone"])),
            "business_email" => sanitize_email((string) ($tenant_settings["business_email"] ?? $base["business_email"])),
            // A sent object replaces the stored one; null, {} or an object of
            // empty strings clears it (the API treats null as "clear" for
            // these two). Missing keys preserve it. Empty objects (decoded by
            // WP as []) become null so the API never gets a JSON list.
            "business_hours" => AlphaRecall_Sanitize::business_hours(array_key_exists("business_hours", $tenant_settings)
                ? $tenant_settings["business_hours"] : $base["business_hours"]),
            "business_social_links" => AlphaRecall_Sanitize::business_social_links(array_key_exists("business_social_links", $tenant_settings)
                ? $tenant_settings["business_social_links"] : $base["business_social_links"]),
            "business_map_url" => esc_url_raw((string) ($tenant_settings["business_map_url"] ?? $base["business_map_url"])),
            "followups_enabled" => array_key_exists("followups_enabled", $tenant_settings)
                ? !empty($tenant_settings["followups_enabled"])
                : !empty($base["followups_enabled"]),
            "enabled_tools" => self::sanitize_enabled_tools($tenant_settings["enabled_tools"] ?? $base["enabled_tools"]),
            "welcome_message" => mb_substr(sanitize_textarea_field((string) ($tenant_settings["welcome_message"] ?? $base["welcome_message"] ?? "")), 0, 500),
            "starter_questions" => self::sanitize_starter_questions($tenant_settings["starter_questions"] ?? $base["starter_questions"] ?? null),
            "auto_config" => self::sanitize_auto_config($tenant_settings["auto_config"] ?? $base["auto_config"] ?? null),
            "retention_chat_messages_days" => $this->sanitize_retention_days($tenant_settings, $base, "retention_chat_messages_days"),
            "retention_analytics_events_days" => $this->sanitize_retention_days($tenant_settings, $base, "retention_analytics_events_days"),
            "retention_contact_submissions_days" => $this->sanitize_retention_days($tenant_settings, $base, "retention_contact_submissions_days"),
            "retention_email_leads_days" => $this->sanitize_retention_days($tenant_settings, $base, "retention_email_leads_days"),
            "retention_appointments_days" => $this->sanitize_retention_days($tenant_settings, $base, "retention_appointments_days"),
            "retention_feedbacks_days" => $this->sanitize_retention_days($tenant_settings, $base, "retention_feedbacks_days"),
            "retention_event_registrations_days" => $this->sanitize_retention_days($tenant_settings, $base, "retention_event_registrations_days"),
            "retention_chat_attachments_days" => $this->sanitize_retention_days($tenant_settings, $base, "retention_chat_attachments_days"),
            "conversation_retention_max_days" => $this->sanitize_retention_days($tenant_settings, $base, "conversation_retention_max_days"),
            "retention_enabled" => self::sanitize_optional_bool(array_key_exists("retention_enabled", $tenant_settings)
                ? $tenant_settings["retention_enabled"] : $base["retention_enabled"]),
        ];
    }

    /** The widget's map choices (Privacy > Sicurezza); "carto" is the retired default. */
    private const MAP_TILE_PROVIDERS = ["protomaps", "carto", "osm_selfhost", "none"];

    /** A stored or sent map choice: one of MAP_TILE_PROVIDERS ("carto" read as "protomaps"), else null. */
    private static function sanitize_map_tile_provider(mixed $value): ?string
    {
        if (!is_string($value) || !in_array($value, self::MAP_TILE_PROVIDERS, true)) {
            return null;
        }
        return $value === "carto" ? "protomaps" : $value;
    }

    /**
     * Validate an IANA timezone, falling back to Europe/Rome.
     *
     * The value is echoed to the admin bundle and used to build DateTimeZone /
     * ZoneInfo keys, so an unrecognised identifier must never survive. Anything
     * PHP's own tz database does not know is replaced rather than rejected --
     * a bad zone should not make the settings screen unsaveable.
     */
    private static function sanitize_timezone($value): string
    {
        if (!is_string($value)) {
            return "Europe/Rome";
        }
        $name = trim($value);
        if ($name === "" || !in_array($name, timezone_identifiers_list(), true)) {
            return "Europe/Rome";
        }
        return $name;
    }

    /**
     * Normalise the auto-generated starter questions coming back from the API.
     * Returns null (rather than an empty array) when there are none, so the
     * widget's "no override" check stays a simple empty() test.
     */
    private static function sanitize_starter_questions($value): ?array
    {
        if (!is_array($value)) {
            return null;
        }
        $questions = [];
        foreach ($value as $item) {
            if (!is_scalar($item)) {
                continue;
            }
            $text = trim(sanitize_text_field((string) $item));
            if ($text === "") {
                continue;
            }
            $questions[] = mb_substr($text, 0, 160);
            if (count($questions) >= 6) {
                break;
            }
        }
        return $questions ? $questions : null;
    }

    /**
     * Provenance block for the auto-generated persona. Only the fields the
     * admin UI displays are kept; anything else the API adds later is dropped
     * rather than stored unvalidated.
     */
    private static function sanitize_auto_config($value): ?array
    {
        if (!is_array($value) || empty($value["generated_at"])) {
            return null;
        }
        $fields = [];
        if (!empty($value["fields"]) && is_array($value["fields"])) {
            foreach ($value["fields"] as $field) {
                if (is_scalar($field)) {
                    $fields[] = sanitize_key((string) $field);
                }
            }
        }
        return [
            "version" => (int) ($value["version"] ?? 1),
            "generated_at" => sanitize_text_field((string) $value["generated_at"]),
            "language" => sanitize_text_field((string) ($value["language"] ?? "")),
            "ingestion_run_id" => isset($value["ingestion_run_id"]) ? (int) $value["ingestion_run_id"] : null,
            "fields" => $fields,
        ];
    }

    /**
     * The address fields of a tenant-settings patch that cannot be saved, as
     * field => reason in the tenant's language. Empty values clear a field and
     * always pass. The admin form runs the same checks first (lib/validate.ts);
     * the API checks the webhook again, against DNS, when it sends.
     *
     * @return array<string, string>
     */
    public static function tenant_settings_input_errors(array $input, string $lang): array
    {
        $it = $lang !== "en-US";
        $errors = [];
        if (array_key_exists("privacy_notice_url", $input)) {
            $url = trim((string) ($input["privacy_notice_url"] ?? ""));
            if ($url !== "" && !self::is_web_url($url)) {
                $errors["privacy_notice_url"] = $it
                    ? "L'informativa privacy deve essere l'indirizzo completo di una pagina, che inizia con https://."
                    : "The privacy notice must be the full address of a page, starting with https://.";
            }
        }
        if (array_key_exists("escalation_email", $input)) {
            $email = trim((string) ($input["escalation_email"] ?? ""));
            if ($email !== "" && !self::is_valid_email($email)) {
                $errors["escalation_email"] = $it
                    ? "L'email per il passaggio al team non è un indirizzo valido."
                    : "The handoff email is not a valid address.";
            }
        }
        if (array_key_exists("escalation_webhook", $input)) {
            $webhook = trim((string) ($input["escalation_webhook"] ?? ""));
            $problem = $webhook === "" ? null : self::webhook_url_problem($webhook);
            if ($problem === "private") {
                $errors["escalation_webhook"] = $it
                    ? "Il webhook porta a una rete interna o a questo server: serve un indirizzo pubblico su internet."
                    : "The webhook leads to an internal network or to this server: it must be a public internet address.";
            } elseif ($problem !== null) {
                $errors["escalation_webhook"] = $it
                    ? "Il webhook deve essere un indirizzo che inizia con https://, senza nome utente o password."
                    : "The webhook must be an address starting with https://, without a user name or password.";
            }
        }
        if (array_key_exists("map_tile_provider", $input)) {
            $provider = $input["map_tile_provider"];
            if ($provider !== null && !in_array($provider, self::MAP_TILE_PROVIDERS, true)) {
                $errors["map_tile_provider"] = $it
                    ? "La scelta della mappa non è tra quelle disponibili."
                    : "The map choice is not one of the available ones.";
            }
        }
        // Dati attività: what the widget and the business_info tool show to
        // visitors. Links are https:// to a public host only, like the webhook.
        if (array_key_exists("business_phone", $input)) {
            $phone = trim((string) ($input["business_phone"] ?? ""));
            if ($phone !== "" && !self::is_valid_phone($phone)) {
                $errors["business_phone"] = $it
                    ? "Il telefono può contenere solo cifre, spazi, + iniziale, parentesi e trattini."
                    : "The phone number may only contain digits, spaces, a leading +, brackets and dashes.";
            }
        }
        if (array_key_exists("business_email", $input)) {
            $email = trim((string) ($input["business_email"] ?? ""));
            if ($email !== "" && !self::is_valid_email($email)) {
                $errors["business_email"] = $it
                    ? "L'email dell'attività non è un indirizzo valido."
                    : "The business email is not a valid address.";
            }
        }
        // [error key, what the message calls it, the URL]
        $links = [];
        if (array_key_exists("business_map_url", $input)) {
            $links[] = ["business_map_url", $it ? "Il link di Google Maps" : "The Google Maps link", $input["business_map_url"]];
        }
        if (array_key_exists("business_social_links", $input)) {
            $social = $input["business_social_links"];
            if ($social !== null && !is_array($social)) {
                $errors["business_social_links"] = $it ? "I profili social non sono validi." : "The social links are not valid.";
            } else {
                foreach ((array) $social as $platform => $url) {
                    $platform = ucfirst((string) preg_replace('/[^a-z0-9_-]/', '', strtolower((string) $platform)));
                    $links[] = ["business_social_links", $it ? "Il profilo {$platform}" : "The {$platform} profile", $url];
                }
            }
        }
        if (array_key_exists("business_hours", $input) && $input["business_hours"] !== null && !is_array($input["business_hours"])) {
            $errors["business_hours"] = $it ? "Gli orari di apertura non sono validi." : "The opening hours are not valid.";
        }
        foreach ($links as [$key, $label, $url]) {
            if (isset($errors[$key])) {
                continue;
            }
            if ($url !== null && !is_scalar($url)) {
                $problem = "format";
            } else {
                $url = trim((string) $url);
                $problem = $url === "" ? null : self::public_link_problem($url);
            }
            if ($problem === "private") {
                $errors[$key] = $it
                    ? "{$label} porta a una rete interna o a questo server: serve un indirizzo pubblico su internet."
                    : "{$label} leads to an internal network or to this server: it must be a public internet address.";
            } elseif ($problem !== null) {
                $errors[$key] = $it
                    ? "{$label} deve essere un indirizzo che inizia con https://, senza nome utente o password."
                    : "{$label} must be an address starting with https://, without a user name or password.";
            }
        }
        foreach (["notification_emails", "weekly_report_recipients"] as $key) {
            if (!array_key_exists($key, $input)) {
                continue;
            }
            $parsed = self::split_email_list((string) ($input[$key] ?? ""));
            $bad = $parsed["invalid"];
            if ($bad) {
                $list = implode(", ", array_slice($bad, 0, 5));
                $errors[$key] = $it
                    ? "Questi indirizzi non sono email valide: {$list}."
                    : "These are not valid email addresses: {$list}.";
            } elseif ($key === "weekly_report_recipients" && count($parsed["emails"]) > 5) {
                // Each address confirms before it gets the report (API app/report_recipients.py, S059).
                $errors[$key] = $it
                    ? "Puoi indicare al massimo 5 indirizzi per il report settimanale."
                    : "You can enter at most 5 addresses for the weekly report.";
            }
        }
        return $errors;
    }

    private static function is_valid_email(string $email): bool
    {
        return filter_var($email, FILTER_VALIDATE_EMAIL) !== false
            && preg_match('/\.[a-z]{2,}$/i', $email) === 1;
    }

    /** Comma separated recipients: the clean, de-duplicated list and the entries that are not emails. */
    public static function split_email_list(string $value): array
    {
        $emails = [];
        $invalid = [];
        foreach (explode(",", $value) as $entry) {
            $entry = trim($entry);
            if ($entry === "") {
                continue;
            }
            if (!self::is_valid_email($entry)) {
                $invalid[] = $entry;
            } elseif (!in_array(strtolower($entry), array_map("strtolower", $emails), true)) {
                $emails[] = $entry;
            }
        }
        return ["emails" => $emails, "invalid" => $invalid];
    }

    /** An http(s) address with a host: what the widget may link to. */
    private static function is_web_url(string $url): bool
    {
        if (preg_match('/\s/', $url)) {
            return false;
        }
        $parts = wp_parse_url($url);
        return is_array($parts)
            && in_array(strtolower((string) ($parts["scheme"] ?? "")), ["http", "https"], true)
            && (string) ($parts["host"] ?? "") !== "";
    }

    /**
     * Why a webhook URL is refused ("format" or "private"), or null. Only
     * http(s), no credentials, and never a host on the server's own network:
     * loopback, private, CGNAT, link-local (cloud metadata 169.254.169.254),
     * reserved IPs and the names that only resolve inside a LAN. A host whose
     * last label is a number (0x7f.1, 2130706433, 127.1) is an IPv4 address to
     * resolvers and is refused too. IPv6 literals are refused in every layer
     * (lib/validate.ts, app/webhook_target.py) so the three agree.
     */
    public static function webhook_url_problem(string $url): ?string
    {
        if (!self::is_web_url($url)) {
            return "format";
        }
        $parts = wp_parse_url($url);
        if (isset($parts["user"]) || isset($parts["pass"])) {
            return "format";
        }
        $host = strtolower(trim((string) $parts["host"], "[]."));
        if (filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) !== false) {
            return self::is_public_ip($host) ? "format" : "private";
        }
        if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
            return self::is_public_ip($host) ? null : "private";
        }
        if ($host === "localhost" || preg_match('/\.(localhost|local|internal|lan|home|arpa)$/', $host)) {
            return "private";
        }
        $labels = explode(".", $host);
        if (preg_match('/^(\d+|0x[0-9a-f]*)$/', (string) end($labels))) {
            return "private";
        }
        if (count($labels) < 2 || strlen($host) > 253) {
            return "format";
        }
        foreach ($labels as $label) {
            if ($label === "" || strlen($label) > 63) {
                return "format";
            }
        }
        return null;
    }

    /**
     * Why a link shown to visitors (Google Maps, social profiles) is refused,
     * or null: the webhook rules plus https:// only, so a visitor never gets
     * a javascript:, data: or plain http: link. Same rule as lib/validate.ts
     * publicLinkProblem and app/schemas.py.
     */
    public static function public_link_problem(string $url): ?string
    {
        $problem = self::webhook_url_problem($url);
        if ($problem !== null) {
            return $problem;
        }
        return stripos(trim($url), "https://") === 0 ? null : "format";
    }

    /** Digits, spaces, ( ) and -, an optional leading +, 5 to 20 digits (lib/validate.ts isPhone). */
    public static function is_valid_phone(string $phone): bool
    {
        $phone = trim($phone);
        if (preg_match('/^\+?[0-9 ()-]+$/', $phone) !== 1) {
            return false;
        }
        $digits = strlen((string) preg_replace('/\D/', '', $phone));
        return $digits >= 5 && $digits <= 20;
    }

    /**
     * The JSON body of a REST request, with every key and string sanitized
     * (AlphaRecall_Sanitize::json()). Callbacks read bodies only through this, then
     * narrow each field to its own type.
     */
    private static function json_body(WP_REST_Request $request): array
    {
        return AlphaRecall_Sanitize::json_array($request->get_json_params());
    }

    /**
     * A string of json_body() for a one-line field. Never sanitize_text_field() on
     * these: a second pass deletes percent-encoded characters ("Listino%20prezzi.pdf")
     * and the address of "Mario <mario@example.com>", which json_body() kept.
     */
    private static function single_line(string $value): string
    {
        return trim((string) preg_replace('/[\r\n\t ]+/', " ", $value));
    }

    /**
     * A body nested deeper or with longer lists than the sanitizer walks is
     * refused with 413 before any callback of this plugin runs.
     *
     * @param mixed $response
     * @param mixed $handler
     * @return mixed
     */
    public function refuse_oversized_body($response, $handler, $request)
    {
        if ($response !== null || !($request instanceof WP_REST_Request)) {
            return $response;
        }
        if (strpos((string) $request->get_route(), "/alpharecall/v1/") !== 0) {
            return $response;
        }
        if (AlphaRecall_Sanitize::too_large($request->get_json_params())) {
            return new WP_Error("alpharecall_body_too_large", "Request body is too large.", ["status" => 413]);
        }
        return $response;
    }

    /**
     * Tools no site can use yet (audit #162): the events tools wait for a
     * dashboard that creates events and lists registrations. The API never
     * offers them; their switches are neither shown nor sent.
     */
    private const HIDDEN_TOOLS = ["event_list", "event_register"];

    /**
     * Which assistant tools are on: a map of tool name to true/false, or null
     * when the owner never chose (every tool of the plan is on).
     *
     * @param mixed $value
     */
    private static function sanitize_enabled_tools($value): ?array
    {
        if (!is_array($value)) {
            return null;
        }
        $clean = [];
        foreach ($value as $tool => $enabled) {
            $tool = is_string($tool) ? sanitize_key($tool) : "";
            if ($tool === "" || !(is_bool($enabled) || is_int($enabled)) || in_array($tool, self::HIDDEN_TOOLS, true)) {
                continue;
            }
            $clean[$tool] = (bool) $enabled;
            if (count($clean) >= 100) {
                break;
            }
        }
        return $clean;
    }

    private static function is_public_ip(string $ip): bool
    {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            return false;
        }
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
            [$a, $b] = array_map("intval", explode(".", $ip));
            // CGNAT 100.64/10, benchmarking 198.18/15 and multicast are not in PHP's ranges.
            return !(($a === 100 && $b >= 64 && $b <= 127) || ($a === 198 && ($b === 18 || $b === 19)) || $a >= 224);
        }
        // IPv6: global unicast only (2000::/3); mapped/compat IPv4 forms are refused.
        return preg_match('/^[23][0-9a-f]{0,3}:/', $ip) === 1;
    }

    private static function sanitize_optional_bool($value): ?bool
    {
        return $value === null ? null : (bool) $value;
    }

    private function sanitize_retention_days(array $tenant_settings, array $base, string $key): ?int
    {
        $value = array_key_exists($key, $tenant_settings)
            ? $tenant_settings[$key]
            : ($base[$key] ?? null);
        if ($value === null || $value === "") {
            return null;
        }
        $days = filter_var($value, FILTER_VALIDATE_INT);
        return $days !== false && $days >= 1 && $days <= 3650 ? $days : null;
    }

    private function sanitize_tenant_settings_patch(array $tenant_settings, array $current): array
    {
        $sanitized = $this->sanitize_tenant_settings($tenant_settings, $current);
        $keys = [
            "chatbot_name",
            "chatbot_role",
            "bot_role",
            "chatbot_tone",
            "response_language",
            "timezone",
            "appointment_require_phone",
            "appointment_alerts_enabled",
            "custom_prompt",
            "helpdesk_enabled",
            "escalation_email",
            "escalation_webhook",
            "allow_handoff",
            "handoff_active",
            "require_visitor_info",
            "privacy_notice_url",
            "privacy_policy_version",
            "auto_register_wp_users",
            "map_tile_provider",
            "bot_shield_mode",
            "email_notify_appointments",
            "email_notify_submissions",
            "email_notify_feedback",
            "notification_emails",
            "weekly_report_enabled",
            "weekly_report_recipients",
            "weekly_report_currency",
            "weekly_report_lead_value_cents",
            "weekly_report_appointment_value_cents",
            "weekly_report_registration_value_cents",
            "weekly_report_hourly_cost_cents",
            "weekly_report_minutes_saved_per_conversation",
            "business_address",
            "business_phone",
            "business_email",
            "business_hours",
            "business_social_links",
            "business_map_url",
            "followups_enabled",
            "enabled_tools",
        ];

        $patch = [];
        foreach ($keys as $key) {
            if (array_key_exists($key, $tenant_settings) && array_key_exists($key, $sanitized)) {
                $patch[$key] = $sanitized[$key];
            }
        }

        if (array_key_exists("chatbot_role", $tenant_settings) || array_key_exists("bot_role", $tenant_settings)) {
            $patch["chatbot_role"] = $sanitized["chatbot_role"];
            $patch["bot_role"] = $sanitized["bot_role"];
        }
        // The generated starter questions the owner removed ([]) or, with Annulla, put back.
        if (is_array($tenant_settings["starter_questions"] ?? null)) {
            $patch["starter_questions"] = $sanitized["starter_questions"] ?? [];
        }

        return $patch;
    }

    private function queue_analytics(int $tenant_id, array $payload): void
    {
        // Cron arguments are serialised into the autoloaded `cron` option, so the
        // envelope has to be bounded before it is queued.
        $payload = $this->bound_analytics_payload($payload);
        if (function_exists("wp_schedule_single_event")) {
            $max_pending = (int) apply_filters(
                "alpharecall_analytics_max_pending_events",
                self::ANALYTICS_MAX_PENDING_EVENTS
            );
            if ($max_pending > 0 && $this->count_pending_analytics_events() >= $max_pending) {
                return;
            }
            // WordPress refuses an event whose hook and args equal one already due
            // within 10 minutes, and every turn queues the same envelope: with cron
            // every 5-15 minutes a burst of turns was logged as one. The id makes
            // each event distinct; handle_log_analytics takes only the first two args.
            wp_schedule_single_event(time(), "alpharecall_log_analytics", [$tenant_id, $payload, wp_generate_uuid4()]);
            return;
        }
        $client = AlphaRecall_Client::get_instance();
        $client->log_analytics($tenant_id, $payload);
    }

    private function bound_analytics_payload(array $payload): array
    {
        $kind = isset($payload["kind"]) && is_scalar($payload["kind"]) ? (string) $payload["kind"] : "";
        if (!in_array($kind, self::ANALYTICS_KINDS, true)) {
            $kind = "conversation";
        }
        $data = isset($payload["data"]) && is_array($payload["data"]) ? $payload["data"] : [];
        $budget = self::ANALYTICS_MAX_DATA_BYTES;
        return [
            "kind" => $kind,
            "data" => $this->bound_analytics_data($data, 1, $budget),
        ];
    }

    private function bound_analytics_data(array $data, int $depth, int &$budget): array
    {
        $bounded = [];
        $keys = 0;
        foreach ($data as $key => $value) {
            if ($keys >= self::ANALYTICS_MAX_KEYS || $budget <= 0) {
                break;
            }
            $clean_key = is_int($key) ? $key : mb_substr((string) $key, 0, self::ANALYTICS_MAX_KEY_LENGTH);
            $budget -= strlen((string) $clean_key) + 4;
            if (is_array($value)) {
                if ($depth >= self::ANALYTICS_MAX_DEPTH) {
                    continue;
                }
                $bounded[$clean_key] = $this->bound_analytics_data($value, $depth + 1, $budget);
            } elseif (is_string($value)) {
                $clean_value = mb_substr($value, 0, self::ANALYTICS_MAX_STRING_LENGTH);
                $budget -= strlen($clean_value);
                $bounded[$clean_key] = $clean_value;
            } elseif (is_int($value) || is_float($value) || is_bool($value) || $value === null) {
                $budget -= 8;
                $bounded[$clean_key] = $value;
            } else {
                continue;
            }
            $keys++;
        }
        return $bounded;
    }

    private function count_pending_analytics_events(): int
    {
        if (!function_exists("_get_cron_array")) {
            return 0;
        }
        $cron = _get_cron_array();
        if (!is_array($cron)) {
            return 0;
        }
        $pending = 0;
        foreach ($cron as $hooks) {
            if (!is_array($hooks) || !isset($hooks["alpharecall_log_analytics"])) {
                continue;
            }
            if (is_array($hooks["alpharecall_log_analytics"])) {
                $pending += count($hooks["alpharecall_log_analytics"]);
            }
        }
        return $pending;
    }

    public function handle_log_analytics(int $tenant_id, array $payload): void
    {
        $client = AlphaRecall_Client::get_instance();
        $client->log_analytics($tenant_id, $payload);
    }

    public function upgrade_request(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $payload = self::json_body($request);
        $company = sanitize_text_field((string) ($payload["company"] ?? ""));
        $name = sanitize_text_field((string) ($payload["name"] ?? ""));
        $email = sanitize_email((string) ($payload["email"] ?? ""));
        $phone = sanitize_text_field((string) ($payload["phone"] ?? ""));
        $plan = sanitize_text_field((string) ($payload["plan"] ?? ""));
        $notes = sanitize_textarea_field((string) ($payload["notes"] ?? ""));
        $domain = (string) ($options["tenant_domain"] ?? home_url());
        $tenant_id = (string) ($options["tenant_id"] ?? "");

        $lines = [
            "New AlphaRecall upgrade request",
            "Website: " . $domain,
            "Tenant ID: " . $tenant_id,
            "Company: " . $company,
            "Contact: " . $name,
            "Email: " . $email,
            "Phone: " . $phone,
            "Requested plan: " . $plan,
            "Notes:",
            $notes,
        ];
        $subject = "AlphaRecall upgrade request";
        $message = implode("\n", $lines);
        // To AlphaRecall, not to the site's own administrator: the page answers "Ti contattiamo".
        $recipient = apply_filters("alpharecall_upgrade_recipient", self::UPGRADE_REQUEST_EMAIL);
        $sent = wp_mail($recipient, $subject, $message, $email !== "" ? ["Reply-To: " . $email] : []);
        if (!$sent) {
            return new WP_REST_Response(["error" => "Unable to send request."], 500);
        }
        return new WP_REST_Response(["status" => "ok"]);
    }

    public function list_support_threads(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_support_threads($tenant_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function list_support_thread_messages(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $thread_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Invalid parameters."], 400);
        }
        $after = sanitize_text_field((string) ($request->get_param("after") ?? ""));
        $client = AlphaRecall_Client::get_instance();
        $result = $client->list_support_thread_messages($tenant_id, $thread_id, $after);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    public function close_support_thread(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $thread_id = (int) ($request["id"] ?? 0);
        if (!$tenant_id || !$thread_id) {
            return new WP_REST_Response(["error" => "Invalid parameters."], 400);
        }
        $client = AlphaRecall_Client::get_instance();
        $result = $client->close_support_thread($tenant_id, $thread_id);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /**
     * What the support panel shows before the owner asks (open problems, the
     * actions offered, when a person answers). The widget's visibility is
     * known only here, so it rides along from the saved options.
     */
    public function support_chat_state(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }
        $chat = (array) ($options["chat_config"] ?? []);
        $mode = (string) ($chat["displayMode"] ?? "production");
        $result = AlphaRecall_Client::get_instance()->support_state($tenant_id, [
            "widget_enabled" => !array_key_exists("enabled", $chat) || !empty($chat["enabled"]),
            "widget_mode" => preg_match('/^[a-z]{1,24}$/', $mode) === 1 ? $mode : "production",
        ]);
        if (is_wp_error($result)) {
            return new WP_REST_Response(["error" => $result->get_error_message()], $this->upstream_status($result));
        }
        return new WP_REST_Response($result);
    }

    /** What a support turn sends to the API: only these four fields, each checked. */
    public static function support_stream_payload(array $payload, array $ids): array
    {
        $conversation_id = $payload["conversation_id"] ?? null;
        // The admin sends {query: "..."}; a plain string is accepted too.
        $input = $payload["input"] ?? null;
        if (is_array($input)) {
            $input = $input["query"] ?? null;
        }
        return [
            "input" => is_string($input) ? $input : "",
            "conversation_id" => is_numeric($conversation_id) && (int) $conversation_id > 0 ? (int) $conversation_id : null,
            "attachment_ids" => $ids,
            "section" => self::support_section($payload["section"] ?? null),
        ];
    }

    /** "assistente/contenuti": the admin page the support message was written from, or null. */
    public static function support_section(mixed $value): ?string
    {
        return is_string($value) && preg_match('/^[a-z]{1,24}(\/[a-z0-9-]{1,40})?$/', $value) === 1 ? $value : null;
    }

    public function support_chat_stream(): void
    {
        // Every answer below is an event stream, the early refusals included.
        if (!headers_sent()) {
            header("Content-Type: text/event-stream; charset=utf-8");
        }
        // Administrators only: the help chat is the site owner's (S076).
        if (!$this->require_admin()) {
            status_header(403);
            echo "data: " . wp_json_encode(["error" => "Unauthorized."]) . "\n\n";
            exit;
        }
        // Verify nonce
        $nonce = isset($_SERVER["HTTP_X_WP_NONCE"]) ? sanitize_text_field(wp_unslash($_SERVER["HTTP_X_WP_NONCE"])) : "";
        if (!$nonce || !wp_verify_nonce($nonce, "wp_rest")) {
            status_header(403);
            echo "data: " . wp_json_encode(["error" => "Invalid nonce."]) . "\n\n";
            exit;
        }
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        $client = AlphaRecall_Client::get_instance();
        $tenant_key = $client->get_tenant_key();
        if (!$tenant_id || !$tenant_key) {
            status_header(400);
            echo "data: " . wp_json_encode(["error" => "Website not configured."]) . "\n\n";
            exit;
        }
        $payload = AlphaRecall_Sanitize::request_json(65536);
        if ($payload === null) {
            status_header(413);
            echo "data: " . wp_json_encode(["error" => "Request body is too large"]) . "\n\n";
            exit;
        }
        $ids = AlphaRecall_Chat_Attachments::ids($payload["attachment_ids"] ?? null);
        if (is_wp_error($ids)) {
            status_header(422);
            echo "data: " . wp_json_encode(["error" => $ids->get_error_message()]) . "\n\n";
            exit;
        }
        $payload = self::support_stream_payload($payload, $ids);
        $api_base = $client->get_api_base();
        if (!$api_base) {
            status_header(502);
            echo "data: " . wp_json_encode(["error" => "Streaming not supported."]) . "\n\n";
            exit;
        }
        // A streamed answer outlives the default time limit, and a compressed
        // response would be held back until it ends: both apply to this request only.
        @set_time_limit(0);
        @ignore_user_abort(true);
        @ini_set("zlib.output_compression", "0");
        @ob_implicit_flush(true);
        while (ob_get_level() > 0) {
            ob_end_flush();
        }
        header("Content-Type: text/event-stream; charset=utf-8");
        header("Cache-Control: no-cache, no-store, must-revalidate");
        header("Pragma: no-cache");
        header("X-Accel-Buffering: no");
        header("Connection: keep-alive");

        $url = rtrim($api_base, "/") . "/support/{$tenant_id}/invoke/stream";
        $relayed = AlphaRecall_SSE_Relay::post($url, self::support_stream_headers($client->support_headers($tenant_id)), $payload, 300);
        if (!$relayed["ok"] || $relayed["status"] >= 400) {
            // JSON error bodies are intentionally filtered from the SSE relay.
            // Report failure explicitly so a denied/failed turn is not silent.
            echo "data: " . wp_json_encode(self::support_stream_error($relayed)) . "\n\n";
            flush();
        }
        exit;
    }

    /**
     * The error event of a failed support turn. The API's code rides along, a
     * code whose detail is written for the dashboard user (USER_FACING_403_CODES)
     * brings that detail, and a 429 its wait; any other API detail stays out,
     * since it can name internals.
     */
    /** The support agent is told the plugin version installed now, not the one recorded when the site connected. */
    public static function support_stream_headers(array $headers): array
    {
        if (defined("ALPHARECALL_PLUGIN_VERSION")) {
            $headers["X-AlphaRecall-Plugin-Version"] = (string) ALPHARECALL_PLUGIN_VERSION;
        }
        return $headers;
    }

    private static function support_stream_error(array $relayed): array
    {
        $status = (int) ($relayed["status"] ?? 0) ?: 502;
        $event = ["error" => "Support request failed.", "status" => $status];
        $body = json_decode((string) ($relayed["body"] ?? ""), true);
        $code = (string) ($relayed["code"] ?? "");
        if ($code === "" && is_array($body) && is_string($body["code"] ?? null) && preg_match('/^[a-z][a-z0-9_]{0,63}$/', $body["code"]) === 1) {
            $code = $body["code"];
        }
        if ($status === 429 && $code === "") {
            $code = "rate_limited";
        }
        if ($code !== "") {
            $event["code"] = $code;
        }
        $detail = is_array($body) && is_string($body["detail"] ?? null) ? trim($body["detail"]) : "";
        if ($detail !== "" && in_array($code, self::USER_FACING_403_CODES, true)) {
            $event["error"] = $detail;
        }
        if ($status === 429) {
            $retry_after = (int) ($relayed["retry_after"] ?? 0);
            $event["retry_after"] = $retry_after > 0 ? $retry_after : self::DEFAULT_RETRY_AFTER;
        }
        return $event;
    }

}
