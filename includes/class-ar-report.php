<?php

if (!defined("ABSPATH")) {
    exit;
}

/**
 * Creates revocable, client-safe AlphaRecall performance report snapshots.
 *
 * Only aggregate metrics are stored. The public token is encrypted at rest and
 * its SHA-256 digest is used for constant-shape lookup on public requests.
 */
class AlphaRecall_Report
{
    private static ?AlphaRecall_Report $instance = null;
    private const OPTION_KEY = "alpharecall_report_share";
    private const ROUTE_VERSION_KEY = "alpharecall_report_route_version";
    private const ROUTE_VERSION = "2";

    public static function get_instance(): AlphaRecall_Report
    {
        if (!self::$instance) {
            self::$instance = new AlphaRecall_Report();
        }
        return self::$instance;
    }

    private function __construct()
    {
        add_action("init", [self::class, "add_rewrite_rule"]);
        add_action("init", [self::class, "ensure_rewrite_rules"], 99);
        add_filter("query_vars", [$this, "query_vars"]);
        // Run before WordPress canonical redirects so anonymous report URLs are
        // rendered directly instead of being normalized into a theme 404.
        add_action("template_redirect", [$this, "render_public_report"], 0);
        add_action("rest_api_init", [$this, "register_routes"]);
    }

    public static function add_rewrite_rule(): void
    {
        add_rewrite_rule(
            "^alpharecall-report/([a-f0-9]{64})/?$",
            'index.php?alpharecall_report=$matches[1]',
            "top"
        );
    }

    public static function ensure_rewrite_rules(): void
    {
        if ((string) get_option(self::ROUTE_VERSION_KEY, "") === self::ROUTE_VERSION) {
            return;
        }
        self::add_rewrite_rule();
        flush_rewrite_rules(false);
        update_option(self::ROUTE_VERSION_KEY, self::ROUTE_VERSION, true);
    }

    public function query_vars(array $vars): array
    {
        $vars[] = "alpharecall_report";
        return $vars;
    }

    public function register_routes(): void
    {
        register_rest_route("alpharecall/v1", "/report-share", [
            [
                "methods" => "GET",
                "permission_callback" => [$this, "can_manage"],
                "callback" => [$this, "get_share"],
            ],
            [
                "methods" => "POST",
                "permission_callback" => [$this, "can_manage"],
                "callback" => [$this, "create_share"],
            ],
            [
                "methods" => "DELETE",
                "permission_callback" => [$this, "can_manage"],
                "callback" => [$this, "revoke_share"],
            ],
        ]);
    }

    public function can_manage(): bool
    {
        return current_user_can("manage_options") || current_user_can("alpharecall_admin");
    }

    public function get_share(): WP_REST_Response
    {
        $record = $this->active_record();
        if (!$record) {
            return new WP_REST_Response(["active" => false]);
        }
        $token = AlphaRecall_Storage::decrypt((string) ($record["token_enc"] ?? ""));
        if (!$this->valid_token($token)) {
            delete_option(self::OPTION_KEY);
            return new WP_REST_Response(["active" => false]);
        }
        return new WP_REST_Response($this->status_payload($record, $token));
    }

    public function create_share(WP_REST_Request $request): WP_REST_Response
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = absint($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return new WP_REST_Response(["error" => "Website not configured."], 400);
        }

        $body = AlphaRecall_Sanitize::json_array($request->get_json_params());
        $days = absint($body["days"] ?? 30);
        if (!in_array($days, [7, 30, 90], true)) {
            return new WP_REST_Response(["error" => "Invalid report period."], 422);
        }
        $expires_in = absint($body["expires_in_days"] ?? 30);
        if (!in_array($expires_in, [0, 7, 30, 90], true)) {
            return new WP_REST_Response(["error" => "Invalid expiry period."], 422);
        }
        $language = sanitize_key((string) ($body["language"] ?? ""));
        if (!in_array($language, ["it", "en"], true)) {
            $tenant_language = (string) ($options["tenant_settings"]["response_language"] ?? "it");
            $language = str_starts_with(strtolower($tenant_language), "en") ? "en" : "it";
        }
        $client_name = sanitize_text_field((string) ($body["client_name"] ?? ""));
        $prepared_by = sanitize_text_field((string) ($body["prepared_by"] ?? ""));
        // Plain text, escaped where the report prints it. wp_html_excerpt() dropped
        // a trailing "&xxxx" as a cut entity even when nothing was cut, so a report
        // for "Rossi&Figli" was titled "Rossi".
        $client_name = mb_substr($client_name ?: sanitize_text_field(get_bloginfo("name")), 0, 100);
        $prepared_by = mb_substr($prepared_by, 0, 100);

        $metrics = AlphaRecall_Client::get_instance()->performance_report($tenant_id, $days);
        if (is_wp_error($metrics)) {
            $error_data = $metrics->get_error_data();
            $error_status = is_array($error_data) ? (int) ($error_data["status"] ?? 502) : 502;
            return new WP_REST_Response(
                ["error" => $metrics->get_error_message()],
                $error_status
            );
        }

        try {
            $token = bin2hex(random_bytes(32));
        } catch (Throwable $e) {
            $token = strtolower(wp_generate_password(64, false, false));
        }
        if (!$this->valid_token($token)) {
            return new WP_REST_Response(["error" => "Could not create a secure report link."], 500);
        }
        $token_enc = AlphaRecall_Storage::encrypt($token);
        if (!$token_enc) {
            return new WP_REST_Response(["error" => "Secure storage is unavailable."], 500);
        }

        $created_at = gmdate("c");
        $expires_at = $expires_in ? gmdate("c", time() + ($expires_in * DAY_IN_SECONDS)) : null;
        $record = [
            "version" => 1,
            "tenant_id" => $tenant_id,
            "token_hash" => hash("sha256", $token),
            "token_enc" => $token_enc,
            "created_at" => $created_at,
            "expires_at" => $expires_at,
            "expires_in_days" => $expires_in,
            "period_days" => $days,
            "language" => $language,
            "client_name" => $client_name,
            "prepared_by" => $prepared_by,
            "site_name" => sanitize_text_field(get_bloginfo("name")),
            "site_url" => esc_url_raw(home_url("/")),
            "accent" => sanitize_hex_color((string) ($options["chat_config"]["primaryColor"] ?? "")) ?: "#2f7d67",
            "metrics" => $metrics,
        ];
        update_option(self::OPTION_KEY, $record, false);
        return new WP_REST_Response($this->status_payload($record, $token), 201);
    }

    public function revoke_share(): WP_REST_Response
    {
        delete_option(self::OPTION_KEY);
        return new WP_REST_Response(["active" => false, "revoked" => true]);
    }

    private function active_record(): ?array
    {
        $record = get_option(self::OPTION_KEY, null);
        if (!is_array($record) || empty($record["token_hash"]) || empty($record["metrics"])) {
            return null;
        }
        $options = AlphaRecall_Settings::get_options();
        $current_tenant_id = absint($options["tenant_id"] ?? 0);
        if (!$current_tenant_id || (int) ($record["tenant_id"] ?? 0) !== $current_tenant_id) {
            delete_option(self::OPTION_KEY);
            return null;
        }
        $expires_at = (string) ($record["expires_at"] ?? "");
        if ($expires_at && strtotime($expires_at) <= time()) {
            delete_option(self::OPTION_KEY);
            return null;
        }
        return $record;
    }

    private function valid_token(string $token): bool
    {
        return preg_match('/^[a-f0-9]{64}$/D', $token) === 1;
    }

    private function public_url(string $token): string
    {
        if (!(string) get_option("permalink_structure", "")) {
            return add_query_arg("alpharecall_report", rawurlencode($token), home_url("/"));
        }
        return trailingslashit(home_url("/alpharecall-report/{$token}"));
    }

    private function status_payload(array $record, string $token): array
    {
        return [
            "active" => true,
            "url" => $this->public_url($token),
            "created_at" => $record["created_at"] ?? null,
            "expires_at" => $record["expires_at"] ?? null,
            "expires_in_days" => (int) ($record["expires_in_days"] ?? 30),
            "period_days" => (int) ($record["period_days"] ?? 30),
            "language" => $record["language"] ?? "it",
            "client_name" => $record["client_name"] ?? "",
            "prepared_by" => $record["prepared_by"] ?? "",
        ];
    }

    public function render_public_report(): void
    {
        $token = (string) get_query_var("alpharecall_report", "");
        if (!$token && isset($_GET["alpharecall_report"])) {
            $token = sanitize_text_field(wp_unslash((string) $_GET["alpharecall_report"]));
        }
        // The request URI fallback keeps friendly report links working even
        // while rewrite rules are stale (for example immediately after an
        // update, or on hosts that delay persisting a rewrite flush).
        if (!$token) {
            $token = $this->token_from_request_uri();
        }
        if (!$token) {
            return;
        }

        $record = $this->active_record();
        if (
            !$record ||
            !$this->valid_token($token) ||
            !hash_equals((string) $record["token_hash"], hash("sha256", $token))
        ) {
            status_header(404);
            nocache_headers();
            header("X-Robots-Tag: noindex, nofollow, noarchive", true);
            $this->render_not_found();
            exit;
        }

        status_header(200);
        nocache_headers();
        header("Content-Type: text/html; charset=utf-8");
        header("X-Robots-Tag: noindex, nofollow, noarchive", true);
        header("Referrer-Policy: no-referrer", true);
        header("X-Content-Type-Options: nosniff", true);
        $assets_origin = $this->asset_origin();
        header("Content-Security-Policy: default-src 'none'; style-src " . $assets_origin . " 'unsafe-inline'; script-src " . $assets_origin . "; font-src " . $assets_origin . "; img-src https: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", true);
        $this->render_report($record, !empty($_GET["print"])); // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- the token in the URL is the access check, print is a display flag.
        exit;
    }

    private function token_from_request_uri(): string
    {
        $request_uri = isset($_SERVER["REQUEST_URI"])
            ? esc_url_raw(wp_unslash((string) $_SERVER["REQUEST_URI"]))
            : "";
        $path = (string) wp_parse_url($request_uri, PHP_URL_PATH);
        if (!$path || !preg_match('~/alpharecall-report/([a-f0-9]{64})/?$~D', $path, $matches)) {
            return "";
        }
        return (string) $matches[1];
    }

    /**
     * The page for an unknown, expired or revoked link: static markup, nothing
     * from the request. In the assistant's language, as a new report defaults to.
     */
    private function render_not_found(): void
    {
        $tenant_language = (string) (AlphaRecall_Settings::get_options()["tenant_settings"]["response_language"] ?? "it");
        $language = str_starts_with(strtolower($tenant_language), "en") ? "en" : "it";
        [$title, $text] = $language === "en"
            ? ["Report unavailable", "This secure report link is invalid, expired, or has been revoked."]
            : ["Report non disponibile", "Questo link sicuro al report non è valido, è scaduto o è stato revocato."];
        ?>
<!doctype html><html lang="<?php echo esc_attr($language); ?>"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title><?php echo esc_html($title); ?></title></head><body style="margin:0;background:#edf0ec;color:#151f1a;font:16px/1.6 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;display:grid;min-height:100vh;place-items:center"><main style="max-width:520px;padding:40px;text-align:center"><div style="display:inline-grid;place-items:center;width:34px;height:34px;background:#151f1a;color:#fff;border-radius:9px;font:700 16px/1 Georgia,serif;margin-bottom:18px">A</div><h1 style="font:400 30px/1.2 Georgia,'Palatino Linotype',serif;margin:0 0 8px"><?php echo esc_html($title); ?></h1><p style="color:#5c6b64;margin:0"><?php echo esc_html($text); ?></p></main></body></html>
        <?php
    }

    /**
     * The report document. Escaping happens at output: the head values with
     * esc_attr()/esc_html(), the body through wp_kses() with the report's own
     * tag list (report_allowed_html()), the stylesheet and script through the
     * WordPress style and script APIs.
     */
    private function render_report(array $record, bool $auto_print): void
    {
        $language = ($record["language"] ?? "it") === "en" ? "en" : "it";
        $labels = $this->labels($language);
        $accent = sanitize_hex_color((string) ($record["accent"] ?? "")) ?: "#2f7d67";
        $title = $labels["title"] . " · " . (string) ($record["client_name"] ?? "");
        $body = $this->report_body_html($record);
        $this->register_report_assets($accent);
        ?>
<!doctype html><html lang="<?php echo esc_attr($language); ?>"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title><?php echo esc_html($title); ?></title><?php wp_print_styles(["alpharecall-report"]); ?></head><body<?php if ($auto_print) : ?> data-auto-print="1"<?php endif; ?>><?php echo wp_kses($body, self::report_allowed_html()); ?><?php wp_print_scripts(["alpharecall-report"]); ?></body></html>
        <?php
    }

    /**
     * Every tag and attribute the report body uses (report_body_html()), for
     * wp_kses() at output. Inline styles are only the bar heights (in
     * %), which safecss_filter_attr() keeps.
     *
     * @return array<string, array<string, bool>>
     */
    public static function report_allowed_html(): array
    {
        $common = ["class" => true, "style" => true, "role" => true, "title" => true, "aria-hidden" => true, "aria-label" => true];
        $tags = [];
        foreach (["b", "caption", "div", "em", "footer", "h1", "h2", "header", "i", "main", "p", "section", "small", "span", "strong", "table", "tbody", "td", "thead", "tr"] as $tag) {
            $tags[$tag] = $common;
        }
        $tags["a"] = $common + ["href" => true];
        $tags["button"] = $common + ["type" => true, "data-*" => true];
        $tags["th"] = $common + ["scope" => true];
        $tags["svg"] = $common + ["viewbox" => true, "fill" => true, "stroke" => true, "stroke-width" => true, "stroke-linecap" => true, "stroke-linejoin" => true];
        $tags["path"] = ["d" => true];
        $tags["rect"] = ["x" => true, "y" => true, "width" => true, "height" => true, "rx" => true];
        return $tags;
    }

    /** The report body, each value escaped as it is put in (and again by wp_kses() at output). */
    private function report_body_html(array $record): string
    {
        $metrics = (array) ($record["metrics"] ?? []);
        $current = (array) ($metrics["current"] ?? []);
        $previous = (array) ($metrics["previous"] ?? []);
        $language = ($record["language"] ?? "it") === "en" ? "en" : "it";
        $labels = $this->labels($language);
        $client_name = esc_html((string) ($record["client_name"] ?? ""));
        $prepared_by = esc_html((string) ($record["prepared_by"] ?? ""));
        $site_name = esc_html((string) ($record["site_name"] ?? "AlphaRecall"));
        $site_url = esc_url((string) ($record["site_url"] ?? home_url("/")));
        $currency = strtoupper((string) ($metrics["currency"] ?? "EUR"));
        $generated = $this->format_date((string) ($record["created_at"] ?? ""), $language);

        $period = esc_html($this->period_label((string) ($metrics["period_start"] ?? ""), (string) ($metrics["period_end"] ?? ""), $language));
        $prepared = $prepared_by ? esc_html($labels["prepared_by"]) . " " . $prepared_by . " · " : "";

        return '<div class="toolbar"><a href="' . $site_url . '" class="site-link">' . $site_name . '</a><button type="button" data-report-print>' . $this->print_icon() . esc_html($labels["save_pdf"]) . '</button></div>'
            . '<main class="report"><header><p class="report-client"><strong>' . $client_name . '</strong><span>' . $period . '</span></p>'
            . '<h1>' . $this->headline_html($current, $previous, $labels, $language) . '</h1>'
            . '<p class="report-lead">' . esc_html($this->lead_text($current, $labels, $language)) . '</p></header>'
            . $this->chart_html((array) ($metrics["series"] ?? []), $current, max(1, (int) ($metrics["period_days"] ?? 1)), $labels, $language)
            . $this->comparison_html($current, $previous, $labels, $language)
            . $this->quality_html($current, $labels, $language)
            . $this->estimate_html($current, $previous, $currency, $labels, $language)
            . '<footer><p>' . $prepared . esc_html($labels["generated_on"] . " " . $generated) . '</p><p>' . esc_html($labels["methodology"]) . '</p></footer></main>';
    }

    /** The kinds of request the assistant collects, in the order the report names them. */
    private const OUTCOMES = ["contact_requests", "email_leads", "appointments", "registrations"];

    /** The result in one sentence: what was collected, else how many conversations; the figure in the accent colour. */
    private function headline_html(array $current, array $previous, array $labels, string $language): string
    {
        $conversations = (int) ($current["conversations"] ?? 0);
        $conversions = (int) ($current["conversions"] ?? 0);
        if ($conversions === 0 && $conversations === 0) {
            return esc_html($labels["headline_empty"]);
        }
        $collected = [];
        foreach (self::OUTCOMES as $key) {
            $count = (int) ($current[$key] ?? 0);
            if ($count > 0) {
                $collected[] = $this->counted($labels["counted"][$key], $count, $language);
            }
        }
        if ($conversions === 0) {
            $what = $this->counted($labels["counted"]["conversations"], $conversations, $language);
        } else {
            $what = $collected ? $this->joined($collected, $labels["and"]) : $this->counted($labels["counted"]["conversions"], $conversions, $language);
        }
        $change = $conversions === 0
            ? $this->change_text($conversations, (int) ($previous["conversations"] ?? 0), $labels)
            : $this->change_text($conversions, (int) ($previous["conversions"] ?? 0), $labels);
        return sprintf(
            esc_html($labels[$conversions === 0 ? "headline_handled" : "headline_collected"]),
            '<b>' . esc_html($what) . '</b>'
        ) . esc_html($change === "" ? "." : ", " . $change . ".");
    }

    private function lead_text(array $current, array $labels, string $language): string
    {
        $conversations = (int) ($current["conversations"] ?? 0);
        $conversions = (int) ($current["conversions"] ?? 0);
        if ($conversations === 0 && $conversions === 0) {
            return $labels["no_activity"];
        }
        $visitors = $this->counted($labels["counted"]["visitors"], (int) ($current["visitors"] ?? 0), $language);
        $replies = $this->counted($labels["counted"]["assistant_replies"], (int) ($current["assistant_replies"] ?? 0), $language);
        if ($conversions === 0) {
            return sprintf($labels["lead_no_outcome"], $visitors, $replies);
        }
        return sprintf($labels["lead"], $this->counted($labels["counted"]["conversations"], $conversations, $language), $visitors, $replies);
    }

    /** "il 23% in più rispetto al periodo precedente"; empty when the previous period had nothing to compare with. */
    private function change_text(int $current, int $previous, array $labels): string
    {
        if ($previous === 0) {
            return "";
        }
        $change = (int) round((($current - $previous) / $previous) * 100);
        if ($change === 0) {
            return $labels["change_same"];
        }
        return sprintf($labels[$change > 0 ? "change_more" : "change_less"], abs($change));
    }

    /** The same change in a table cell: +23%, -8%, or a dash when there is nothing to compare with. */
    private function change_cell(int $current, int $previous): string
    {
        if ($previous === 0) {
            return "–";
        }
        $change = (int) round((($current - $previous) / $previous) * 100);
        return $change === 0 ? "=" : ($change > 0 ? "+" : "−") . abs($change) . "%";
    }

    /** @param string[] $items */
    private function joined(array $items, string $and): string
    {
        $last = array_pop($items);
        return $items ? implode(", ", $items) . " " . $and . " " . $last : (string) $last;
    }

    /** Conversations over the period, one bar per day (or per group of days), the requests collected written above. */
    private function chart_html(array $series, array $current, int $period_days, array $labels, string $language): string
    {
        if (!$series || (int) ($current["conversations"] ?? 0) === 0) {
            return "";
        }
        $source_count = count($series);
        $group_size = $source_count > 45 ? 7 : ($source_count > 14 ? 2 : 1);
        $points = [];
        foreach (array_chunk($series, $group_size) as $group) {
            $points[] = [
                "date" => $this->short_date((string) ($group[0]["date"] ?? ""), $language),
                "label" => $this->compact_date_label((string) ($group[0]["date"] ?? ""), (string) ($group[count($group) - 1]["date"] ?? ""), $language),
                "conversations" => array_sum(array_map(fn($row) => (int) ($row["conversations"] ?? 0), $group)),
                "conversions" => array_sum(array_map(fn($row) => (int) ($row["conversions"] ?? 0), $group)),
            ];
        }
        $axis_max = $this->nice_axis_max(max(1, ...array_column($points, "conversations")));
        $point_count = count($points);
        $label_every = max(1, (int) ceil($point_count / 5));
        $bars = "";
        $table_rows = "";
        foreach ($points as $index => $point) {
            $height = $point["conversations"] > 0 ? max(2, round(($point["conversations"] / $axis_max) * 100)) : 0;
            // A label too close to the last one gives way to it.
            $show_label = $index === 0 || $index === $point_count - 1
                || ($index % $label_every === 0 && $point_count - 1 - $index >= $label_every);
            $collected = $point["conversions"] > 0 ? '<em>+' . esc_html($this->number($point["conversions"], $language)) . '</em>' : "";
            $bars .= '<div class="bar"><i style="height:' . esc_attr((string) $height) . '%">' . $collected . '</i>'
                . ($show_label ? '<span>' . esc_html($point["date"]) . '</span>' : "") . '</div>';
            $table_rows .= '<tr><th scope="row">' . esc_html($point["label"]) . '</th><td>' . esc_html($this->number($point["conversations"], $language)) . '</td><td>' . esc_html($this->number($point["conversions"], $language)) . '</td></tr>';
        }
        $average = $this->number((int) ($current["conversations"] ?? 0) / $period_days, $language, 1);
        $note = sprintf($labels["chart_average"], $average) . ($group_size === 1 ? "" : " " . sprintf($labels["chart_groups"], $group_size));
        $has_collected = array_sum(array_column($points, "conversions")) > 0;
        return '<section class="report-chart"><h2>' . esc_html($labels["chart_title"]) . '</h2><p class="note">' . esc_html($note . ($has_collected ? " " . $labels["chart_collected"] : "")) . '</p>'
            . '<div class="plot" aria-hidden="true"><div class="scale"><span>' . esc_html($this->number($axis_max, $language)) . '</span><span>0</span></div><div class="bars">' . $bars . '</div></div>'
            . '<table class="visually-hidden"><caption>' . esc_html($labels["chart_title"]) . '</caption><tbody><tr><th scope="col">' . esc_html($labels["day"]) . '</th><th scope="col">' . esc_html($labels["conversations"]) . '</th><th scope="col">' . esc_html($labels["conversions"]) . '</th></tr>' . $table_rows . '</tbody></table></section>';
    }

    private function short_date(string $value, string $language): string
    {
        $time = strtotime($value);
        return $time ? gmdate($language === "it" ? "d/m" : "M j", $time) : "–";
    }

    /** The days a bar adds up, for the table screen readers get. */
    private function compact_date_label(string $first, string $last, string $language): string
    {
        $label = $this->short_date($first, $language);
        return $first === $last ? $label : $label . "–" . $this->short_date($last, $language);
    }

    private function nice_axis_max(int $value): int
    {
        if ($value <= 4) {
            return max(1, $value);
        }
        $magnitude = 10 ** floor(log10($value));
        $normalized = $value / $magnitude;
        foreach ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10] as $nice) {
            if ($normalized <= $nice) {
                break;
            }
        }
        return (int) ceil($nice * $magnitude);
    }

    /** Every figure of the report beside the previous period's, the requests by kind under their total. */
    private function comparison_html(array $current, array $previous, array $labels, string $language): string
    {
        $rows = "";
        foreach (["conversations", "visitors", "assistant_replies", "conversions", ...self::OUTCOMES] as $key) {
            $now = (int) ($current[$key] ?? 0);
            $before = (int) ($previous[$key] ?? 0);
            $rows .= '<tr' . (in_array($key, self::OUTCOMES, true) ? ' class="part"' : "") . '><th scope="row">' . esc_html($labels[$key]) . '</th><td>' . esc_html($this->number($now, $language)) . '</td><td>' . esc_html($this->number($before, $language)) . '</td><td>' . esc_html($this->change_cell($now, $before)) . '</td></tr>';
        }
        return '<section><h2>' . esc_html($labels["comparison_title"]) . '</h2><table class="figures"><thead><tr><td></td><th scope="col">' . esc_html($labels["current_period"]) . '</th><th scope="col">' . esc_html($labels["previous_period"]) . '</th><th scope="col">' . esc_html($labels["change"]) . '</th></tr></thead><tbody>' . $rows . '</tbody></table></section>';
    }

    private function quality_html(array $current, array $labels, string $language): string
    {
        $conversations = (int) ($current["conversations"] ?? 0);
        if ($conversations === 0) {
            return "";
        }
        // The Statistiche figure: takeovers and operator replies too. An older API or stored report has only the escalation rows.
        $handed_off = (int) ($current["handed_off"] ?? $current["escalations"] ?? 0);
        $feedback_count = (int) ($current["feedback_count"] ?? 0);
        $rated = $feedback_count > 0 && isset($current["feedback_average"]);
        $lines = [
            [$labels["actions_per_100"], $labels["actions_per_100_note"], $this->number(((int) ($current["conversions"] ?? 0) / $conversations) * 100, $language, 1)],
            [$labels["replies_per_conversation"], $labels["replies_per_conversation_note"], $this->number((int) ($current["assistant_replies"] ?? 0) / $conversations, $language, 1)],
            [$labels["handoff_rate"], $labels["handoff_rate_note"], $this->number(($handed_off / $conversations) * 100, $language, 1)],
            [$labels["feedback_score"], $rated ? $this->counted($labels["feedback_count"], $feedback_count, $language) : $labels["no_feedback"], $rated ? $this->number((float) $current["feedback_average"], $language, 1) . "/5" : "–"],
        ];
        $html = "";
        foreach ($lines as [$label, $note, $value]) {
            $html .= '<tr><th scope="row">' . esc_html($label) . '<small>' . esc_html($note) . '</small></th><td>' . esc_html($value) . '</td></tr>';
        }
        return '<section><h2>' . esc_html($labels["quality_title"]) . '</h2><table class="figures"><tbody>' . $html . '</tbody></table></section>';
    }

    /** What the owner's own values say the results are worth: one sentence each, named as estimates. */
    private function estimate_html(array $current, array $previous, string $currency, array $labels, string $language): string
    {
        $sentences = [];
        if (!empty($current["has_pipeline_assumptions"])) {
            $value = (int) ($current["estimated_pipeline_value_cents"] ?? 0);
            $change = $this->change_text($value, (int) ($previous["estimated_pipeline_value_cents"] ?? 0), $labels);
            $sentences[] = sprintf($labels["estimate_value"], $this->money($value, $currency, $language)) . ($change === "" ? "." : ", " . $change . ".");
        }
        if (!empty($current["has_time_assumption"])) {
            $sentences[] = sprintf($labels["estimate_time"], $this->number((int) ($current["estimated_minutes_saved"] ?? 0) / 60, $language, 1));
        }
        if (!$sentences) {
            return "";
        }
        return '<section><h2>' . esc_html($labels["estimate_title"]) . '</h2><p>' . esc_html(implode(" ", $sentences)) . '</p><p class="note">' . esc_html($labels["estimate_note"]) . '</p></section>';
    }

    /** "1 – 31 ottobre 2026": the month and the year are written once when both days share them. */
    private function period_label(string $first, string $last, string $language): string
    {
        $from = strtotime($first);
        $to = strtotime($last);
        if (!$from || !$to) {
            return "–";
        }
        $months = $language === "it"
            ? ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"]
            : ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        $day = fn(int $time, bool $month, bool $year) => gmdate("j", $time) . ($month ? " " . $months[(int) gmdate("n", $time) - 1] : "") . ($year ? " " . gmdate("Y", $time) : "");
        $same_year = gmdate("Y", $from) === gmdate("Y", $to);
        $same_month = $same_year && gmdate("n", $from) === gmdate("n", $to);
        return $day($from, !$same_month, !$same_year) . " – " . $day($to, true, true);
    }

    private function format_date(string $value, string $language): string
    {
        $timestamp = strtotime($value);
        if (!$timestamp) {
            return "–";
        }
        return $language === "it" ? gmdate("d/m/Y", $timestamp) : gmdate("M j, Y", $timestamp);
    }

    private function money(int $cents, string $currency, string $language): string
    {
        $symbols = ["EUR" => "€", "USD" => "$", "GBP" => "£"];
$amount = $this->number($cents / 100, $language, $cents % 100 === 0 ? 0 : 2);
        $symbol = $symbols[$currency] ?? $currency;
        // Italian writes the symbol after the figure, English before it.
        return $language === "it" ? $amount . "\u{00A0}" . $symbol : $symbol . (isset($symbols[$currency]) ? "" : " ") . $amount;
    }

    /** A number in the report's language, whatever the site's locale (number_format_i18n() follows that one). */
    private function number(float $value, string $language, int $decimals = 0): string
    {
        return $language === "it"
            ? number_format($value, $decimals, ",", ".")
            : number_format($value, $decimals, ".", ",");
    }

    /** The label's singular or plural form with its count: [singular, plural]. */
    private function counted(array $forms, int $count, string $language): string
    {
        return sprintf($forms[$count === 1 ? 0 : 1], $this->number($count, $language));
    }

    private function labels(string $language): array
    {
        if ($language === "en") {
            return [
                "title" => "AlphaRecall report",
                "generated_on" => "Generated on",
                "prepared_by" => "Prepared by",
                "save_pdf" => "Save as PDF",
                "and" => "and",
                "counted" => [
                    "conversations" => ["%s conversation", "%s conversations"],
                    "visitors" => ["%s visitor", "%s visitors"],
                    "assistant_replies" => ["%s reply", "%s replies"],
                    "conversions" => ["%s request", "%s requests"],
                    "contact_requests" => ["%s contact request", "%s contact requests"],
                    "email_leads" => ["%s new contact", "%s new contacts"],
                    "appointments" => ["%s appointment", "%s appointments"],
                    "registrations" => ["%s registration", "%s registrations"],
                ],
                "headline_collected" => "The assistant collected %s",
                "headline_handled" => "The assistant handled %s",
                "headline_empty" => "No conversations in this period.",
                "lead" => "It handled %1\$s with %2\$s and gave %3\$s.",
                "lead_no_outcome" => "It talked with %1\$s and gave %2\$s. No requests or appointments in this period.",
                "no_activity" => "Nobody wrote to the assistant on these days.",
                "change_more" => "%s%% more than in the previous period",
                "change_less" => "%s%% fewer than in the previous period",
                "change_same" => "the same as in the previous period",
                "chart_title" => "Conversations day by day",
                "chart_average" => "%s a day on average.",
                "chart_groups" => "Each bar adds up %s days.",
                "chart_collected" => "Above the bars, the requests collected.",
                "day" => "Day",
                "conversations" => "Conversations",
                "visitors" => "Visitors",
                "assistant_replies" => "Assistant replies",
                "conversions" => "Requests collected",
                "contact_requests" => "Contact requests",
                "email_leads" => "Contacts collected",
                "appointments" => "Appointments",
                "registrations" => "Registrations",
                "comparison_title" => "Compared with the previous period",
                "current_period" => "Now",
                "previous_period" => "Before",
                "change" => "Change",
                "quality_title" => "How it works with visitors",
                "actions_per_100" => "Requests per 100 conversations",
                "actions_per_100_note" => "How often a conversation ends with a contact or an appointment.",
                "replies_per_conversation" => "Replies per conversation",
                "replies_per_conversation_note" => "How long a conversation is, on average.",
                "handoff_rate" => "Handed to the team per 100 conversations",
                "handoff_rate_note" => "Conversations a person of the team continued.",
                "feedback_score" => "Average rating",
                "feedback_count" => ["From %s rating by visitors.", "From %s ratings by visitors."],
                "no_feedback" => "No visitor left a rating in this period.",
                "estimate_title" => "What it is worth, estimated",
                "estimate_value" => "The requests collected have a potential value of %s",
                "estimate_time" => "The assistant saved the team about %s hours.",
                "estimate_note" => "Worked out from the values set by the business, not from confirmed sales.",
                "methodology" => "The figures are the assistant's real activity on the site in the period shown.",
            ];
        }
        return [
            "title" => "Report AlphaRecall",
            "generated_on" => "Creato il",
            "prepared_by" => "Preparato da",
            "save_pdf" => "Salva come PDF",
            "and" => "e",
            "counted" => [
                "conversations" => ["%s conversazione", "%s conversazioni"],
                "visitors" => ["%s visitatore", "%s visitatori"],
                "assistant_replies" => ["%s risposta", "%s risposte"],
                "conversions" => ["%s richiesta", "%s richieste"],
                "contact_requests" => ["%s richiesta di contatto", "%s richieste di contatto"],
                "email_leads" => ["%s nuovo contatto", "%s nuovi contatti"],
                "appointments" => ["%s appuntamento", "%s appuntamenti"],
                "registrations" => ["%s iscrizione", "%s iscrizioni"],
            ],
            "headline_collected" => "L'assistente ha raccolto %s",
            "headline_handled" => "L'assistente ha gestito %s",
            "headline_empty" => "Nessuna conversazione in questo periodo.",
            "lead" => "Ha gestito %1\$s con %2\$s e ha dato %3\$s.",
            "lead_no_outcome" => "Ha parlato con %1\$s e ha dato %2\$s. In questo periodo non sono arrivate richieste né appuntamenti.",
            "no_activity" => "In questi giorni nessuno ha scritto all'assistente.",
            "change_more" => "il\u{00A0}%s%% in più rispetto al periodo precedente",
            "change_less" => "il\u{00A0}%s%% in meno rispetto al periodo precedente",
            "change_same" => "come nel periodo precedente",
            "chart_title" => "Conversazioni giorno per giorno",
            "chart_average" => "In media %s al giorno.",
            "chart_groups" => "Ogni barra somma %s giorni.",
            "chart_collected" => "Sopra le barre, le richieste raccolte.",
            "day" => "Giorno",
            "conversations" => "Conversazioni",
            "visitors" => "Visitatori",
            "assistant_replies" => "Risposte dell'assistente",
            "conversions" => "Richieste raccolte",
            "contact_requests" => "Richieste di contatto",
            "email_leads" => "Contatti raccolti",
            "appointments" => "Appuntamenti",
            "registrations" => "Iscrizioni",
            "comparison_title" => "Confronto con il periodo precedente",
            "current_period" => "Ora",
            "previous_period" => "Prima",
            "change" => "Variazione",
            "quality_title" => "Come lavora con i visitatori",
            "actions_per_100" => "Richieste ogni 100 conversazioni",
            "actions_per_100_note" => "Quante volte una conversazione finisce con un contatto o un appuntamento.",
            "replies_per_conversation" => "Risposte per conversazione",
            "replies_per_conversation_note" => "Quanto dura in media una conversazione.",
            "handoff_rate" => "Passate al team ogni 100 conversazioni",
            "handoff_rate_note" => "Conversazioni proseguite da una persona del team.",
            "feedback_score" => "Valutazione media",
            "feedback_count" => ["Da %s valutazione dei visitatori.", "Da %s valutazioni dei visitatori."],
            "no_feedback" => "Nessun visitatore ha lasciato una valutazione in questo periodo.",
            "estimate_title" => "Quanto vale, in stima",
            "estimate_value" => "Le richieste raccolte hanno un valore potenziale di %s",
            "estimate_time" => "L'assistente ha fatto risparmiare al team circa %s ore.",
            "estimate_note" => "Calcolato sui valori indicati dall'attività, non su vendite confermate.",
            "methodology" => "I numeri sono l'attività reale dell'assistente sul sito nel periodo indicato.",
        ];
    }

    private function print_icon(): string
    {
        return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>';
    }

    /**
     * The report's stylesheet and print script (assets/css/report.css,
     * assets/js/report.js), printed by render_report() through
     * wp_print_styles() / wp_print_scripts(). The accent of the record is the
     * only inline rule.
     */
    private function register_report_assets(string $accent): void
    {
        $version = defined("ALPHARECALL_PLUGIN_VERSION") ? ALPHARECALL_PLUGIN_VERSION : null;
        wp_register_style("alpharecall-report", ALPHARECALL_PLUGIN_URL . "assets/css/report.css", [], $version);
        wp_add_inline_style("alpharecall-report", ":root{--accent:" . $accent . "}");
        wp_register_script("alpharecall-report", ALPHARECALL_PLUGIN_URL . "assets/js/report.js", [], $version, false);
    }

    /** Origin (scheme://host[:port]) the plugin's assets load from, for the report's CSP. */
    private function asset_origin(): string
    {
        $parts = wp_parse_url(ALPHARECALL_PLUGIN_URL);
        if (!is_array($parts) || empty($parts["host"])) {
            return "'self'";
        }
        $scheme = ($parts["scheme"] ?? "") === "http" ? "http" : "https";
        return $scheme . "://" . $parts["host"] . (isset($parts["port"]) ? ":" . (int) $parts["port"] : "");
    }
}
