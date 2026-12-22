<?php
/**
 * First-run connection: explicit consent before the plugin talks to the
 * AlphaRecall service, and the secret-free enrolment that gets the site its key.
 *
 * WordPress.org guideline 7: a plugin may not contact an external server
 * without the site owner's explicit consent. Until an administrator ticks the
 * box on the connection screen, AlphaRecall_Client::get_api_base() returns an empty
 * base, so no request leaves the site, the dashboard shows only this screen and
 * the chat widget is not rendered.
 *
 * Installs that carry the platform secret (the zip released from our own
 * repository and handed to clients who signed a contract) or that were already
 * connected before this screen existed count as consented, so they keep
 * working unchanged.
 *
 * Enrolment without a shared secret (see app/tenant_enrollment.py in the API):
 * the plugin keeps a random challenge for a few minutes, asks the API to enrol
 * its domain, and the API calls back the public route
 * /wp-json/alpharecall/v1/enroll/verify with a nonce. The site answers with
 * HMAC-SHA256(challenge, "domain|nonce"), which only the site that started the
 * enrolment can compute. The route reveals nothing else and answers 404 when no
 * enrolment is in progress.
 *
 * @package AlphaRecall
 */

if (!defined("ABSPATH")) {
    exit;
}

class AlphaRecall_Connect
{
    /** Consent record, kept apart from alpharecall_settings and its sanitizer. */
    public const OPTION = "alpharecall_connection";
    private const CHALLENGE_TRANSIENT = "alpharecall_enroll_challenge";
    private const CHALLENGE_TTL = 10 * MINUTE_IN_SECONDS;
    private const LOCK_OPTION = "alpharecall_enroll_lock";

    public const SERVICE_URL = "https://alpharecall.com/";
    public const TERMS_URL = "https://alpharecall.com/terms-and-conditions/";
    public const PRIVACY_URL = "https://alpharecall.com/privacy-policy/";

    /**
     * The Terms of Service version an administrator accepts on these screens. A new
     * value asks every site's administrator to accept again (render_terms_update()).
     * OWNER: set the final version and check the clause list (specific_approval_clauses())
     * against the lawyer-reviewed Terms before release; see docs/LAUNCH-COMPLIANCE.md.
     */
    public const TERMS_VERSION = "2026-11-draft";
    /**
     * Whether TERMS_VERSION and the clause list are the final, lawyer-reviewed text. While
     * false, sites already connected are not asked to accept (no record of a draft); new
     * connections still tick both boxes. OWNER (2026-12-22): wait for the lawyer's review,
     * then set true together with the final text.
     */
    public const TERMS_FINAL = false;
    private const TERMS_SYNC_RETRY = 5 * MINUTE_IN_SECONDS;
    /** What an administrator typed in a refused form, shown again with the reasons (per user). */
    private const DRAFT_TRANSIENT = "alpharecall_signup_draft_";
    private const DRAFT_TTL = 15 * MINUTE_IN_SECONDS;

    public static function init(): void
    {
        add_action("admin_post_alpharecall_connect", [self::class, "handle_connect"]);
        add_action("admin_post_alpharecall_accept_terms", [self::class, "handle_accept_terms"]);
        add_action("admin_init", [self::class, "maybe_sync_terms_acceptance"], 20);
        add_action("rest_api_init", [self::class, "register_routes"]);
    }

    /**
     * The clauses of the Terms that the administrator approves specifically (art. 1341-1342
     * of the Italian Civil Code), listed beside the second checkbox with the articles of the
     * published Terms they are in: check the numbers whenever the Terms change.
     *
     * @return string[]
     */
    public static function specific_approval_clauses(): array
    {
        return [
            __("limitation of AlphaRecall's liability (articles 11 and 12);", "alpharecall"),
            __("AlphaRecall's right to suspend or interrupt the service (articles 5, 8 and 9);", "alpharecall"),
            __("automatic renewal of the subscription and how to cancel it (articles 5 and 7);", "alpharecall"),
            __("changes to the Terms and to the prices (articles 4 and 14);", "alpharecall"),
            __("withdrawal and termination of the contract (articles 7 and 9);", "alpharecall"),
            __("governing law and exclusive place of jurisdiction (article 15).", "alpharecall"),
        ];
    }

    /** SHA-256 of the version and the clause text as shown, kept with the acceptance. */
    public static function clauses_text_hash(): string
    {
        return hash("sha256", self::TERMS_VERSION . "\n" . implode("\n", self::specific_approval_clauses()));
    }

    /**
     * The 11 digits of a valid Italian VAT number (partita IVA), or null. Accepts an
     * optional "IT" prefix and spaces, dots or dashes between the digits. The 11th digit
     * is the official check digit: digits in odd positions are summed as they are, those
     * in even positions doubled (minus 9 above 9), and (10 - sum mod 10) mod 10 must be
     * the last digit. Same rule as app/billing_details.py in the API.
     */
    public static function normalize_vat_number(string $raw): ?string
    {
        $value = strtoupper((string) preg_replace('/[\s.\-]+/u', "", $raw));
        if (strncmp($value, "IT", 2) === 0) {
            $value = substr($value, 2);
        }
        if (preg_match('/^\d{11}$/', $value) !== 1 || $value === "00000000000") {
            return null;
        }
        $sum = 0;
        for ($i = 0; $i < 10; $i++) {
            $digit = (int) $value[$i];
            if ($i % 2 === 1) {
                $digit *= 2;
                if ($digit > 9) {
                    $digit -= 9;
                }
            }
            $sum += $digit;
        }
        return (10 - $sum % 10) % 10 === (int) $value[10] ? $value : null;
    }

    /** The billing fields of the signup form: name attribute suffix => [label, autocomplete, max length]. */
    private static function billing_field_specs(): array
    {
        return [
            "company_name" => [__("Company name (ragione sociale)", "alpharecall"), "organization", 255],
            "vat_number" => [__("VAT number (partita IVA)", "alpharecall"), "off", 32],
            "street" => [__("Street address and number", "alpharecall"), "street-address", 255],
            "postal_code" => [__("Postcode (CAP)", "alpharecall"), "postal-code", 5],
            "city" => [__("City", "alpharecall"), "address-level2", 120],
            "province" => [__("Province", "alpharecall"), "address-level1", 2],
            "country" => [__("Country", "alpharecall"), "country-name", 64],
        ];
    }

    /**
     * Check the billing details typed in the form. Returns [values, errors]: the cleaned
     * values (partita IVA as 11 digits, province upper case) and a reason per wrong field.
     *
     * @param array<string,string> $raw
     * @return array{0: array<string,string>, 1: array<string,string>}
     */
    public static function validate_billing(array $raw): array
    {
        $clean = static fn($value): string => trim((string) preg_replace('/\s+/u', " ", (string) $value));
        $values = [];
        foreach (array_keys(self::billing_field_specs()) as $key) {
            $values[$key] = $clean($raw[$key] ?? "");
        }
        if ($values["country"] === "") {
            $values["country"] = "Italia";
        }
        $values["province"] = strtoupper($values["province"]);
        $errors = [];
        $length = static fn(string $value): int => function_exists("mb_strlen") ? mb_strlen($value) : strlen($value);
        if ($length($values["company_name"]) < 2 || $length($values["company_name"]) > 255) {
            $errors["company_name"] = __("Enter the company name.", "alpharecall");
        }
        if ($values["vat_number"] === "") {
            $errors["vat_number"] = __("Enter the VAT number.", "alpharecall");
        } else {
            $vat = self::normalize_vat_number($values["vat_number"]);
            if ($vat === null) {
                $errors["vat_number"] = __("This is not a valid Italian VAT number: it has 11 digits and the last one must match the check digit.", "alpharecall");
            } else {
                $values["vat_number"] = $vat;
            }
        }
        if ($length($values["street"]) < 3 || $length($values["street"]) > 255) {
            $errors["street"] = __("Enter the street and number.", "alpharecall");
        }
        if (preg_match('/^\d{5}$/', $values["postal_code"]) !== 1) {
            $errors["postal_code"] = __("The postcode has 5 digits.", "alpharecall");
        }
        if ($length($values["city"]) < 2 || $length($values["city"]) > 120) {
            $errors["city"] = __("Enter the city.", "alpharecall");
        }
        if (preg_match('/^[A-Z]{2}$/', $values["province"]) !== 1) {
            $errors["province"] = __("Enter the province as 2 letters, for example MI.", "alpharecall");
        }
        if ($length($values["country"]) < 2 || $length($values["country"]) > 64) {
            $errors["country"] = __("Enter the country.", "alpharecall");
        }
        return [$values, $errors];
    }

    /** The billing details this site gave, or null (sites connected before the form asked for them). */
    public static function billing_record(): ?array
    {
        $record = get_option(self::OPTION, []);
        $billing = is_array($record) ? ($record["billing"] ?? null) : null;
        return is_array($billing) && !empty($billing["vat_number"]) ? $billing : null;
    }

    /** The acceptance stored on this site, or null. */
    public static function terms_record(): ?array
    {
        $record = get_option(self::OPTION, []);
        $terms = is_array($record) ? ($record["terms"] ?? null) : null;
        return is_array($terms) ? $terms : null;
    }

    /**
     * Whether an administrator still has to accept the current Terms: a site connected
     * before this screen asked for it, a managed install, or an older Terms version.
     * The "alpharecall_require_terms_acceptance" filter can turn the request off.
     */
    public static function needs_terms_acceptance(): bool
    {
        if (!self::TERMS_FINAL || !self::has_consent() || !apply_filters("alpharecall_require_terms_acceptance", true)) {
            return false;
        }
        $terms = self::terms_record();
        return !$terms || ($terms["version"] ?? "") !== self::TERMS_VERSION;
    }

    /** The administrator's IP, as AlphaRecall_Rest::forwarded_client_ip() reads it behind trusted proxies. */
    private static function client_ip(): string
    {
        if (class_exists("AlphaRecall_Rest")) {
            return AlphaRecall_Rest::forwarded_client_ip();
        }
        $remote = trim(sanitize_text_field(wp_unslash((string) ($_SERVER["REMOTE_ADDR"] ?? ""))));
        return filter_var($remote, FILTER_VALIDATE_IP) ? $remote : "";
    }

    /**
     * Read the two required checkboxes of a submitted form. Returns the acceptance to
     * store, or null when one of them is missing.
     */
    private static function ticked(string $name): bool
    {
        return isset($_POST[$name]) // phpcs:ignore WordPress.Security.NonceVerification.Missing -- the callers check the nonce first.
            && sanitize_text_field(wp_unslash($_POST[$name])) === "1"; // phpcs:ignore WordPress.Security.NonceVerification.Missing
    }

    /** The billing fields as posted (not yet validated). */
    private static function billing_from_post(): array
    {
        $raw = [];
        foreach (array_keys(self::billing_field_specs()) as $key) {
            $name = "alpharecall_billing_" . $key;
            $raw[$key] = isset($_POST[$name]) ? sanitize_text_field(wp_unslash($_POST[$name])) : ""; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- the callers check the nonce first.
        }
        return $raw;
    }

    /**
     * Check a submitted form: both checkboxes and, when asked for, the billing details.
     * Returns [billing values, errors by field] ("terms" for a missing checkbox).
     */
    private static function check_form(bool $needs_billing): array
    {
        $errors = [];
        if (!self::ticked("alpharecall_agree")) {
            $errors["agree"] = __("Tick this box to continue.", "alpharecall");
        }
        if (!self::ticked("alpharecall_clauses")) {
            $errors["clauses"] = __("Tick this box to continue.", "alpharecall");
        }
        $billing = [];
        if ($needs_billing) {
            [$billing, $billing_errors] = self::validate_billing(self::billing_from_post());
            $errors += $billing_errors;
        }
        return [$billing, $errors];
    }

    /** Keep what was typed and why it was refused, for the form shown after the redirect. */
    private static function store_draft(array $billing_raw, array $errors): void
    {
        set_transient(self::DRAFT_TRANSIENT . get_current_user_id(), [
            "billing" => $billing_raw,
            "errors" => $errors,
        ], self::DRAFT_TTL);
    }

    /** The refused form of the current user, read once. */
    private static function take_draft(): array
    {
        $key = self::DRAFT_TRANSIENT . get_current_user_id();
        $draft = get_transient($key);
        if ($draft !== false) {
            delete_transient($key);
        }
        return is_array($draft) ? $draft : [];
    }

    /**
     * The acceptance to store for a submitted form whose checkboxes are both ticked
     * (check_form() first). $billing is the company name, partita IVA and address
     * declared with it, kept as evidence and sent to AlphaRecall with the acceptance.
     */
    private static function acceptance_from_post(string $source, ?array $billing): array
    {
        $user = wp_get_current_user();
        return [
            "version" => self::TERMS_VERSION,
            "accepted_at" => time(),
            "professional" => true,
            "clauses" => true,
            "clauses_hash" => self::clauses_text_hash(),
            "ip" => self::client_ip(),
            "user_agent" => mb_substr(sanitize_text_field(wp_unslash((string) ($_SERVER["HTTP_USER_AGENT"] ?? ""))), 0, 512),
            "user_id" => (int) $user->ID,
            "user_name" => (string) $user->display_name,
            "user_email" => (string) $user->user_email,
            "source" => $source,
            "billing" => $billing,
            "synced_at" => 0,
            "sync_attempt_at" => 0,
        ];
    }

    private static function store_terms(array $terms): void
    {
        $record = get_option(self::OPTION, []);
        $record = is_array($record) ? $record : [];
        $record["terms"] = $terms;
        update_option(self::OPTION, $record, false);
    }

    /**
     * Send the stored acceptance to AlphaRecall once the site has its key (admin_init).
     * A failure is retried a few minutes later; the API keeps every acceptance it receives.
     */
    public static function maybe_sync_terms_acceptance(): void
    {
        // An administrator's page load only: admin_init also runs for admin-ajax calls from visitors.
        if (wp_doing_ajax() || !current_user_can("manage_options")) {
            return;
        }
        $terms = self::terms_record();
        if (!$terms || !empty($terms["synced_at"]) || !empty($terms["sync_refused"]) || !self::has_consent()) {
            return;
        }
        if (time() - (int) ($terms["sync_attempt_at"] ?? 0) < self::TERMS_SYNC_RETRY) {
            return;
        }
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return;
        }
        $terms["sync_attempt_at"] = time();
        self::store_terms($terms);
        $result = AlphaRecall_Client::get_instance()->record_terms_acceptance($tenant_id, [
            "terms_version" => (string) $terms["version"],
            "professional_confirmed" => !empty($terms["professional"]),
            "clauses_approved" => !empty($terms["clauses"]),
            "clauses_text_hash" => (string) ($terms["clauses_hash"] ?? ""),
            "accepted_at" => gmdate("Y-m-d\\TH:i:s\\Z", (int) $terms["accepted_at"]),
            "ip_address" => ($terms["ip"] ?? "") !== "" ? (string) $terms["ip"] : null,
            "user_agent" => (string) ($terms["user_agent"] ?? ""),
            "wp_user_id" => (int) ($terms["user_id"] ?? 0),
            "user_name" => mb_substr((string) ($terms["user_name"] ?? ""), 0, 255),
            "user_email" => is_email((string) ($terms["user_email"] ?? "")) && strlen((string) $terms["user_email"]) <= 320 ? (string) $terms["user_email"] : null,
            "site_url" => home_url("/"),
            "source" => ($terms["source"] ?? "") === "reaccept" ? "reaccept" : "connect",
            "plugin_version" => ALPHARECALL_PLUGIN_VERSION,
        ] + (is_array($terms["billing"] ?? null) && !empty($terms["billing"]["vat_number"])
            ? ["billing" => array_intersect_key($terms["billing"], self::billing_field_specs())]
            : []));
        if (is_wp_error($result)) {
            // A permanent refusal (4xx other than auth, timeout or rate limit) is not retried
            // every few minutes forever; accepting the Terms again stores a fresh record.
            $status = (int) (((array) $result->get_error_data())["status"] ?? 0);
            if ($status >= 400 && $status < 500 && !in_array($status, [401, 403, 408, 429], true)) {
                $terms["sync_refused"] = $status;
                self::store_terms($terms);
            }
            return;
        }
        $terms["synced_at"] = time();
        self::store_terms($terms);
    }

    /**
     * A client zip (marked ALPHARECALL_MANAGED_INSTALL, never WordPress.org) or a
     * site the platform runs with its secret in wp-config.php: consented on
     * install. Either way the key comes from the domain proof unless the
     * secret is defined (AlphaRecall_Client::fetch_tenant_key).
     */
    public static function is_managed_install(): bool
    {
        return AlphaRecall_Settings::has_platform_secret() || AlphaRecall_Settings::is_managed_release();
    }

    /**
     * Whether the plugin may contact the AlphaRecall service. Reads the raw
     * options (no AlphaRecall_Settings::get_options()) because get_api_base() calls this.
     */
    public static function has_consent(): bool
    {
        if (self::is_managed_install()) {
            return true;
        }
        $record = get_option(self::OPTION, []);
        if (is_array($record) && !empty($record["consent_at"])) {
            return true;
        }
        // Sites connected before the consent screen existed.
        $settings = get_option("alpharecall_settings", []);
        return is_array($settings) && !empty($settings["tenant_id"]);
    }

    /**
     * Whether the widget may show the "Powered by Alpha Recall" link: only
     * when the owner chose it (guideline 10), on the connection screen or
     * later in Personalizzazione > Widget (the /branding/attribution route).
     * The same on every plan and every kind of install (guideline 5): the plan
     * never shows or hides it. Sites connected before the connection screen
     * existed and managed installs have no recorded choice, so it stays off
     * until the owner turns it on. The "alpharecall_show_attribution" filter
     * overrides the choice.
     */
    public static function attribution_allowed(): bool
    {
        return (bool) apply_filters("alpharecall_show_attribution", self::attribution_choice());
    }

    /** The owner's "Powered by Alpha Recall" choice; off when none was made. */
    public static function attribution_choice(): bool
    {
        $record = get_option(self::OPTION, []);
        return is_array($record) && !empty($record["show_attribution"]);
    }

    /** Record the owner's choice. Every site can change it, on any plan. */
    public static function set_attribution(bool $show): bool
    {
        $record = get_option(self::OPTION, []);
        $record = is_array($record) ? $record : [];
        $record["show_attribution"] = $show;
        update_option(self::OPTION, $record, false);
        return true;
    }

    public static function can_manage(): bool
    {
        return current_user_can("manage_options");
    }

    /** GET/POST /branding/attribution: {editable, shown}. */
    public static function attribution_response(): WP_REST_Response
    {
        // "editable" stays in the answer for dashboards built before every
        // site could change it; it is always true now.
        return new WP_REST_Response(
            ["editable" => true, "shown" => self::attribution_allowed()],
            200,
            ["Cache-Control" => "no-store, private"]
        );
    }

    public static function save_attribution(WP_REST_Request $request): WP_REST_Response
    {
        self::set_attribution((bool) $request->get_param("show"));
        return self::attribution_response();
    }

    public static function register_routes(): void
    {
        // Guideline 10: the owner who opted in to the credit link can turn it
        // off again from the dashboard, on any plan.
        register_rest_route("alpharecall/v1", "/branding/attribution", [
            [
                "methods" => "GET",
                "permission_callback" => [self::class, "can_manage"],
                "callback" => [self::class, "attribution_response"],
            ],
            [
                "methods" => "POST",
                "permission_callback" => [self::class, "can_manage"],
                "callback" => [self::class, "save_attribution"],
                "args" => [
                    "show" => ["type" => "boolean", "required" => true],
                ],
            ],
        ]);
        register_rest_route("alpharecall/v1", "/enroll/verify", [
            "methods" => "GET",
            // Public on purpose: the AlphaRecall API calls it, unauthenticated,
            // while this site enrols. It only proves knowledge of a short-lived
            // random challenge and returns 404 when no enrolment is running.
            "permission_callback" => "__return_true",
            "callback" => [self::class, "verify_enrollment"],
            "args" => [
                "nonce" => [
                    "type" => "string",
                    "required" => true,
                    "validate_callback" => static fn($value): bool => is_string($value)
                        && preg_match('/^[A-Za-z0-9_-]{16,128}$/', $value) === 1,
                ],
            ],
        ]);
    }

    public static function verify_enrollment(WP_REST_Request $request): WP_REST_Response
    {
        $pending = get_transient(self::CHALLENGE_TRANSIENT);
        $headers = ["Cache-Control" => "no-store, private"];
        if (!is_array($pending) || empty($pending["challenge"]) || empty($pending["domain"])) {
            return new WP_REST_Response(["error" => "no_enrollment"], 404, $headers);
        }
        $nonce = sanitize_text_field((string) $request->get_param("nonce"));
        $proof = hash_hmac("sha256", $pending["domain"] . "|" . $nonce, (string) $pending["challenge"]);
        return new WP_REST_Response(["proof" => $proof], 200, $headers);
    }

    /**
     * Ask the API for this site's key by proving control of the domain.
     *
     * @return array|WP_Error The /tenants/enroll response (tenant_id, domain, api_key, status).
     */
    public static function enroll(AlphaRecall_Client $client, string $domain)
    {
        // The site's own route: under its folder for a WordPress in a folder
        // (https://example.com/blog/wp-json/...), which the API requires for
        // the address "example.com/blog" (app/tenant_enrollment.py).
        $verify_url = rest_url("alpharecall/v1/enroll/verify");
        // One enrolment at a time: every success issues a new key, so parallel
        // requests of a site that lost its key must not race each other.
        $now = time();
        if (!add_option(self::LOCK_OPTION, $now, "", false)) {
            if ($now - (int) get_option(self::LOCK_OPTION, 0) < self::CHALLENGE_TTL) {
                return new WP_Error("alpharecall_enroll_busy", "Connection already in progress.", ["status" => 409]);
            }
            update_option(self::LOCK_OPTION, $now, false);
        }
        $challenge = wp_generate_password(64, false, false);
        set_transient(self::CHALLENGE_TRANSIENT, ["challenge" => $challenge, "domain" => self::signed_site($domain)], self::CHALLENGE_TTL);
        try {
            return $client->enroll_domain([
                "domain" => $domain,
                "verify_url" => $verify_url,
                "challenge" => $challenge,
            ]);
        } finally {
            delete_transient(self::CHALLENGE_TRANSIENT);
            delete_option(self::LOCK_OPTION);
        }
    }

    /**
     * The site as the proof signs it: the host lower-cased, the folder as it is
     * ("Shop.Example.com" -> "shop.example.com", "Example.com/Blog/" ->
     * "example.com/Blog"). The API checks the HMAC over the whole site, so a
     * proof for a folder never counts for the root of its host or the reverse.
     */
    public static function signed_site(string $domain): string
    {
        $domain = trim($domain);
        $slash = strpos($domain, "/");
        if ($slash === false) {
            return strtolower($domain);
        }
        return strtolower(substr($domain, 0, $slash)) . "/" . trim(substr($domain, $slash + 1), "/");
    }

    /**
     * Record the administrator's consent. The connection itself runs on the
     * next admin page load (AlphaRecall_Settings::maybe_bootstrap(), before admin_init),
     * the same path every other bootstrap takes; its outcome shows on the dashboard.
     */
    public static function handle_connect(): void
    {
        if (!current_user_can("manage_options")) {
            wp_die(esc_html__("You are not allowed to connect this site.", "alpharecall"), 403);
        }
        check_admin_referer("alpharecall_connect");
        $back = admin_url("admin.php?page=alpharecall-dashboard");
        [$billing, $errors] = self::check_form(true);
        if ($errors) {
            self::store_draft(self::billing_from_post(), $errors);
            wp_safe_redirect(add_query_arg("alpharecall_connect_error", "form", $back));
            exit;
        }
        $terms = self::acceptance_from_post("connect", $billing);
        $show_attribution = self::ticked("alpharecall_attribution");
        update_option(self::OPTION, [
            "consent_at" => time(),
            "consent_user" => get_current_user_id(),
            "show_attribution" => $show_attribution,
            "billing" => $billing + ["updated_at" => time()],
            "terms" => $terms,
        ], false);
        $options = AlphaRecall_Settings::get_options();
        if (empty($options["tenant_id"])) {
            // Connect right away on the next page load, whatever an earlier attempt left.
            $options["pending_bootstrap"] = true;
            $options["bootstrap_last_attempt"] = 0;
            AlphaRecall_Settings::persist($options);
        }
        wp_safe_redirect($back);
        exit;
    }

    /** The update screen's form: a new Terms version, or a site that never accepted them. */
    public static function handle_accept_terms(): void
    {
        if (!current_user_can("manage_options")) {
            wp_die(esc_html__("You are not allowed to accept the Terms for this site.", "alpharecall"), 403);
        }
        check_admin_referer("alpharecall_accept_terms");
        $back = admin_url("admin.php?page=alpharecall-dashboard");
        // A site that already gave its billing details is not asked again; one that signed up
        // before the form asked for them gives them here, with the new Terms.
        $known = self::billing_record();
        [$billing, $errors] = self::check_form($known === null);
        if ($errors) {
            self::store_draft(self::billing_from_post(), $errors);
            wp_safe_redirect(add_query_arg("alpharecall_connect_error", "form", $back));
            exit;
        }
        if ($known === null) {
            $record = get_option(self::OPTION, []);
            $record = is_array($record) ? $record : [];
            $record["billing"] = $billing + ["updated_at" => time()];
            update_option(self::OPTION, $record, false);
        }
        $declared = $known ?? $billing;
        self::store_terms(self::acceptance_from_post("reaccept", array_intersect_key($declared, self::billing_field_specs())));
        self::maybe_sync_terms_acceptance();
        wp_safe_redirect($back);
        exit;
    }

    /** One field's error line, empty and hidden while there is none (the script fills it too). */
    private static function render_field_error(string $key, array $errors): void
    {
        $message = (string) ($errors[$key] ?? "");
        printf(
            '<p id="alpharecall-error-%1$s" class="ar-connect-error"%2$s>%3$s</p>',
            esc_attr($key),
            $message === "" ? " hidden" : "",
            esc_html($message)
        );
    }

    /**
     * Company name, partita IVA and billing address, all required. $values is what was
     * typed (a refused form) or stored; $errors the reason per field.
     */
    private static function render_billing_fields(array $values, array $errors): void
    {
        ?>
        <fieldset class="ar-connect-billing">
            <legend><?php esc_html_e("Billing details", "alpharecall"); ?></legend>
            <p class="description"><?php esc_html_e("The details of your business, the holder of the service. All fields are required.", "alpharecall"); ?></p>
            <div class="ar-connect-grid">
                <?php foreach (self::billing_field_specs() as $key => [$label, $autocomplete, $max]) :
                    $id = "alpharecall-billing-" . str_replace("_", "-", $key);
                    $value = (string) ($values[$key] ?? ($key === "country" ? "Italia" : ""));
                    $invalid = isset($errors[$key]);
                    $extra = "";
                    if ($key === "vat_number") {
                        $extra = ' inputmode="text" spellcheck="false" placeholder="' . esc_attr__("11 digits, e.g. 01234567897", "alpharecall") . '"';
                    } elseif ($key === "postal_code") {
                        $extra = ' inputmode="numeric" pattern="[0-9]{5}"';
                    } elseif ($key === "province") {
                        $extra = ' pattern="[A-Za-z]{2}" placeholder="MI"';
                    }
                    ?>
                    <div class="ar-connect-field ar-connect-field--<?php echo esc_attr(str_replace("_", "-", $key)); ?>">
                        <label for="<?php echo esc_attr($id); ?>"><?php echo esc_html($label); ?></label>
                        <input
                            type="text"
                            id="<?php echo esc_attr($id); ?>"
                            name="alpharecall_billing_<?php echo esc_attr($key); ?>"
                            value="<?php echo esc_attr($value); ?>"
                            maxlength="<?php echo (int) $max; ?>"
                            autocomplete="<?php echo esc_attr($autocomplete); ?>"
                            data-field="<?php echo esc_attr($key); ?>"
                            required
                            aria-describedby="alpharecall-error-<?php echo esc_attr($key); ?>"
                            <?php echo $invalid ? 'aria-invalid="true"' : ""; ?>
                            <?php echo $extra; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built above from fixed strings and esc_attr__(). ?>
                        />
                        <?php self::render_field_error($key, $errors); ?>
                    </div>
                <?php endforeach; ?>
            </div>
        </fieldset>
        <?php
    }

    /**
     * The two required checkboxes, not ticked: the Terms with the professional declaration,
     * and the specific approval with its clauses listed beside it.
     */
    private static function render_terms_fields(array $errors): void
    {
        $terms_link = '<a href="' . esc_url(self::TERMS_URL) . '" target="_blank" rel="noopener noreferrer">' . esc_html__("Terms of Service", "alpharecall") . "</a>";
        $allowed = ["a" => ["href" => [], "target" => [], "rel" => []]];
        ?>
        <div class="ar-connect-check">
            <input type="checkbox" id="alpharecall-agree" name="alpharecall_agree" value="1" required aria-describedby="alpharecall-error-agree" <?php echo isset($errors["agree"]) ? 'aria-invalid="true"' : ""; ?> />
            <div>
                <label for="alpharecall-agree">
                    <?php
                    echo wp_kses(
                        sprintf(
                            /* translators: %s: "Terms of Service" link */
                            esc_html__("I accept the %s and confirm that I am acting as a professional with a VAT number (P.IVA)", "alpharecall"),
                            $terms_link
                        ),
                        $allowed
                    );
                    ?>
                </label>
                <?php self::render_field_error("agree", $errors); ?>
            </div>
        </div>
        <div class="ar-connect-check">
            <input type="checkbox" id="alpharecall-clauses" name="alpharecall_clauses" value="1" required aria-describedby="alpharecall-clauses-list alpharecall-error-clauses" <?php echo isset($errors["clauses"]) ? 'aria-invalid="true"' : ""; ?> />
            <div>
                <label for="alpharecall-clauses"><?php esc_html_e("Under articles 1341 and 1342 of the Italian Civil Code, I specifically approve these clauses of the Terms of Service:", "alpharecall"); ?></label>
                <ul id="alpharecall-clauses-list" class="ar-connect-clauses">
                    <?php foreach (self::specific_approval_clauses() as $clause) : ?>
                        <li><?php echo esc_html($clause); ?></li>
                    <?php endforeach; ?>
                </ul>
                <?php self::render_field_error("clauses", $errors); ?>
            </div>
        </div>
        <p class="description">
            <?php
            /* translators: %s: Terms of Service version */
            echo esc_html(sprintf(__("Terms of Service version %s.", "alpharecall"), self::TERMS_VERSION));
            ?>
        </p>
        <?php
    }

    /** The messages the form's script shows, in the site's language. */
    private static function form_messages_attr(): string
    {
        $messages = [
            "required" => [
                "company_name" => __("Enter the company name.", "alpharecall"),
                "vat_number" => __("Enter the VAT number.", "alpharecall"),
                "street" => __("Enter the street and number.", "alpharecall"),
                "postal_code" => __("The postcode has 5 digits.", "alpharecall"),
                "city" => __("Enter the city.", "alpharecall"),
                "province" => __("Enter the province as 2 letters, for example MI.", "alpharecall"),
                "country" => __("Enter the country.", "alpharecall"),
            ],
            "vat" => __("This is not a valid Italian VAT number: it has 11 digits and the last one must match the check digit.", "alpharecall"),
            "box" => __("Tick this box to continue.", "alpharecall"),
        ];
        return esc_attr((string) wp_json_encode($messages));
    }

    /** The notice above a refused form. */
    private static function render_form_notice(string $status): void
    {
        if ($status === "form") : ?>
            <div class="notice notice-error inline"><p><?php esc_html_e("Some details are missing or not valid: check the fields marked below.", "alpharecall"); ?></p></div>
        <?php elseif ($status === "consent") : ?>
            <div class="notice notice-error inline"><p><?php esc_html_e("Please tick both boxes to continue.", "alpharecall"); ?></p></div>
        <?php endif;
    }

    /** Shown instead of the dashboard to an administrator who has not accepted the current Terms. */
    public static function render_terms_update(): void
    {
        $status = isset($_GET["alpharecall_connect_error"]) ? sanitize_key(wp_unslash($_GET["alpharecall_connect_error"])) : ""; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- display-only flag set by our own redirect.
        $icon = ALPHARECALL_PLUGIN_URL . "assets/img/alpharecall-icon.png";
        $draft = self::take_draft();
        $errors = $status !== "" ? (array) ($draft["errors"] ?? []) : [];
        $known = self::billing_record();
        $privacy_link = '<a href="' . esc_url(self::PRIVACY_URL) . '" target="_blank" rel="noopener noreferrer">' . esc_html__("Privacy Policy", "alpharecall") . "</a>";
        ?>
        <div class="wrap ar-connect">
            <div class="card">
                <h1><img src="<?php echo esc_url($icon); ?>" alt="" /><?php esc_html_e("Accept the Terms of Service", "alpharecall"); ?></h1>
                <?php self::render_form_notice($status); ?>
                <p><?php esc_html_e("To keep using the AlphaRecall dashboard, an administrator of this site needs to accept the current Terms of Service. The assistant on your site keeps working in the meantime.", "alpharecall"); ?></p>
                <p><?php esc_html_e("We keep a record of the acceptance (date, time, IP address, name and e-mail of the administrator) as proof, and send a copy to that e-mail.", "alpharecall"); ?></p>
                <form method="post" action="<?php echo esc_url(admin_url("admin-post.php")); ?>" class="ar-connect-form" novalidate data-messages="<?php echo self::form_messages_attr(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped by form_messages_attr(). ?>">
                    <?php wp_nonce_field("alpharecall_accept_terms"); ?>
                    <input type="hidden" name="action" value="alpharecall_accept_terms" />
                    <?php if ($known === null) : ?>
                        <?php self::render_billing_fields((array) ($draft["billing"] ?? []), $errors); ?>
                    <?php endif; ?>
                    <?php self::render_terms_fields($errors); ?>
                    <p>
                        <?php
                        echo wp_kses(
                            /* translators: %s: "Privacy Policy" link */
                            sprintf(esc_html__("How we handle your data: %s.", "alpharecall"), $privacy_link),
                            ["a" => ["href" => [], "target" => [], "rel" => []]]
                        );
                        ?>
                    </p>
                    <?php submit_button(__("Accept and continue", "alpharecall"), "primary", "submit", false); ?>
                </form>
            </div>
        </div>
        <?php
    }

    public static function enqueue_assets(): void
    {
        wp_register_style("alpharecall-connect", false, [], ALPHARECALL_PLUGIN_VERSION);
        wp_enqueue_style("alpharecall-connect");
        wp_add_inline_style(
            "alpharecall-connect",
            ".ar-connect{max-width:720px;margin:32px auto;padding:0 16px}"
            . ".ar-connect .card{max-width:none;padding:24px 28px}"
            . ".ar-connect h1{display:flex;align-items:center;gap:12px;margin:0 0 8px}"
            . ".ar-connect h1 img{width:40px;height:40px;border-radius:8px}"
            . ".ar-connect ul{list-style:disc;margin-left:20px}"
            . ".ar-connect-check{display:flex;gap:8px;align-items:flex-start;margin:14px 0}"
            . ".ar-connect-check>input{margin-top:3px;flex:none}"
            . ".ar-connect-check label{display:block}"
            . ".ar-connect label.ar-connect-optional{display:flex;gap:8px;align-items:flex-start;margin:12px 0}"
            . ".ar-connect label.ar-connect-optional input{margin-top:3px;flex:none}"
            . ".ar-connect ul.ar-connect-clauses{margin:6px 0 0 18px}"
            . ".ar-connect ul.ar-connect-clauses li{margin:2px 0}"
            . ".ar-connect-billing{margin:20px 0 8px;padding:0;border:0;min-width:0}"
            . ".ar-connect-billing legend{font-size:14px;font-weight:600;padding:0;margin:0 0 2px}"
            . ".ar-connect-billing>.description{margin:0 0 10px}"
            . ".ar-connect-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px 12px}"
            . ".ar-connect-field{margin:0 0 6px;display:flex;flex-direction:column;gap:4px;grid-column:span 6}"
            . ".ar-connect-field label{font-weight:500}"
            . ".ar-connect-field input{width:100%;max-width:none;margin:0}"
            . ".ar-connect-field input[aria-invalid=true]{border-color:#d63638}"
            // Neutral focus, no coloured ring (WordPress draws a blue one by default).
            . ".ar-connect input[type=text]:focus{border-color:#50575e;box-shadow:0 0 0 1px #50575e;outline:0}"
            . ".ar-connect input[type=checkbox]:focus{border-color:#50575e;box-shadow:0 0 0 1px #50575e;outline:0}"
            . ".ar-connect-field--company-name{grid-column:span 3}"
            . ".ar-connect-field--vat-number{grid-column:span 3}"
            . ".ar-connect-field--postal-code{grid-column:span 1}"
            . ".ar-connect-field--city{grid-column:span 2}"
            . ".ar-connect-field--province{grid-column:span 1}"
            . ".ar-connect-field--province input{text-transform:uppercase}"
            . ".ar-connect-field--country{grid-column:span 2}"
            . ".ar-connect-error{margin:0;color:#b32d2e;font-size:13px}"
            . ".ar-connect-error[hidden]{display:none}"
            // 782px is where WordPress enlarges its form text: CAP + city and province + country share a row each.
            . "@media (max-width:782px){.ar-connect .card{padding:18px 16px}.ar-connect-field--company-name,.ar-connect-field--vat-number{grid-column:span 6}"
            . ".ar-connect-field--postal-code,.ar-connect-field--province{grid-column:span 2}.ar-connect-field--city,.ar-connect-field--country{grid-column:span 4}}"
        );
        // Inline checks of the signup form (assets/js/connect.js), the same rules as
        // validate_billing(); the server checks again after the submit.
        wp_enqueue_script("alpharecall-connect", ALPHARECALL_PLUGIN_URL . "assets/js/connect.js", [], ALPHARECALL_PLUGIN_VERSION, true);
    }


    public static function render(): void
    {
        $status = isset($_GET["alpharecall_connect_error"]) ? sanitize_key(wp_unslash($_GET["alpharecall_connect_error"])) : ""; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- display-only flag set by our own redirect.
        $icon = ALPHARECALL_PLUGIN_URL . "assets/img/alpharecall-icon.png";
        $draft = current_user_can("manage_options") ? self::take_draft() : [];
        $errors = $status !== "" ? (array) ($draft["errors"] ?? []) : [];
        $privacy_link = '<a href="' . esc_url(self::PRIVACY_URL) . '" target="_blank" rel="noopener noreferrer">' . esc_html__("Privacy Policy", "alpharecall") . "</a>";
        ?>
        <div class="wrap ar-connect">
            <div class="card">
                <h1><img src="<?php echo esc_url($icon); ?>" alt="" /><?php esc_html_e("Connect AlphaRecall", "alpharecall"); ?></h1>
                <?php if (!current_user_can("manage_options")) : ?>
                    <p><?php esc_html_e("AlphaRecall is not connected yet. Ask a site administrator to connect it.", "alpharecall"); ?></p>
                <?php else : ?>
                    <?php self::render_form_notice($status); ?>
                    <p><?php esc_html_e("AlphaRecall adds an AI assistant to your site. The assistant runs on the AlphaRecall cloud service, so the plugin needs your permission before it connects to it.", "alpharecall"); ?></p>
                    <p><strong><?php esc_html_e("When you connect, this site sends to AlphaRecall:", "alpharecall"); ?></strong></p>
                    <ul>
                        <li><?php esc_html_e("the site address, to create your account, and the site name, shown in your dashboard and reports;", "alpharecall"); ?></li>
                        <li><?php esc_html_e("the company name, VAT number and billing address you enter below, to identify the customer of the service;", "alpharecall"); ?></li>
                        <li><?php esc_html_e("the pages, posts, products and documents you choose to sync, so the assistant can answer from them;", "alpharecall"); ?></li>
                        <li><?php esc_html_e("the messages visitors write in the chat, the files they attach, the contact details they choose to leave, and their IP address, used against abuse;", "alpharecall"); ?></li>
                        <li><?php esc_html_e("the settings you change in the AlphaRecall dashboard, with the WordPress user ID, e-mail address and role of whoever makes the change;", "alpharecall"); ?></li>
                        <li><?php esc_html_e("the name and e-mail address of the administrator who accepts the Terms, with the date, time and IP address, as proof of the acceptance and to send service e-mails about the account (welcome, end of the trial, renewals, payments).", "alpharecall"); ?></li>
                    </ul>
                    <p><?php esc_html_e("Nothing is sent before you connect. You can disconnect at any time by deactivating the plugin.", "alpharecall"); ?></p>
                    <form method="post" action="<?php echo esc_url(admin_url("admin-post.php")); ?>" class="ar-connect-form" novalidate data-messages="<?php echo self::form_messages_attr(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped by form_messages_attr(). ?>">
                        <?php wp_nonce_field("alpharecall_connect"); ?>
                        <input type="hidden" name="action" value="alpharecall_connect" />
                        <?php self::render_billing_fields((array) ($draft["billing"] ?? []), $errors); ?>
                        <?php self::render_terms_fields($errors); ?>
                        <label class="ar-connect-optional">
                            <input type="checkbox" name="alpharecall_attribution" value="1" />
                            <span><?php esc_html_e("Optional: show a small \"Powered by Alpha Recall\" link in the chat widget.", "alpharecall"); ?></span>
                        </label>
                        <p>
                            <?php
                            echo wp_kses(
                                /* translators: %s: "Privacy Policy" link */
                                sprintf(esc_html__("With the Connect button you allow this site to connect to the AlphaRecall service. How we handle your data: %s.", "alpharecall"), $privacy_link),
                                ["a" => ["href" => [], "target" => [], "rel" => []]]
                            );
                            ?>
                        </p>
                        <?php submit_button(__("Connect", "alpharecall"), "primary", "submit", false); ?>
                    </form>
                <?php endif; ?>
            </div>
        </div>
        <?php
    }
}
