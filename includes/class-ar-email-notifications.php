<?php
/**
 * AlphaRecall_Email_Notifications
 *
 * Sends email notifications via wp_mail() when new appointments,
 * contact submissions, or feedback are created. Uses WP-Cron to
 * poll the API every 2 minutes and mail what was created since the
 * newest record already mailed (a cursor per type, see
 * check_and_notify()). Each notification type can be toggled in Settings.
 */

if (!defined("ABSPATH")) {
    exit;
}

class AlphaRecall_Email_Notifications
{
    private const CRON_HOOK = "alpharecall_check_notifications";
    private const INTERVAL_KEY = "alpharecall_2min";
    /** The shared "last check" time of older versions: read once as the starting cursor, then removed. */
    private const LAST_CHECK_OPTION = "alpharecall_notify_last_check";
    /** Per type, the created_at (UTC) of the newest record already mailed. */
    private const CURSORS_OPTION = "alpharecall_notify_cursors";
    private const PAGE_SIZE = 50;
    /** At most this many pages per type and run: a flood of more than 250 records mails the newest 250. */
    private const MAX_PAGES = 5;
    /** A mail wp_mail() keeps refusing is retried for a day, then skipped. */
    private const RETRY_FOR_SECONDS = 86400;

    private static ?self $instance = null;

    public static function get_instance(): self
    {
        if (self::$instance === null) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    private function __construct()
    {
        add_filter("cron_schedules", [$this, "register_interval"]);
        add_action(self::CRON_HOOK, [$this, "check_and_notify"]);
        add_action("init", [$this, "ensure_scheduled"]);

        // Clean up on deactivation
        register_deactivation_hook(ALPHARECALL_PLUGIN_PATH . "alpharecall.php", [$this, "deactivate"]);
    }

    public function register_interval(array $schedules): array
    {
        if (!isset($schedules[self::INTERVAL_KEY])) {
            $schedules[self::INTERVAL_KEY] = [
                "interval" => 120, // 2 minutes
                "display" => "Every 2 minutes (AlphaRecall)",
            ];
        }
        return $schedules;
    }

    public function ensure_scheduled(): void
    {
        if (!wp_next_scheduled(self::CRON_HOOK)) {
            wp_schedule_event(time(), self::INTERVAL_KEY, self::CRON_HOOK);
        }
    }

    public function deactivate(): void
    {
        wp_clear_scheduled_hook(self::CRON_HOOK);
    }

    /**
     * Main cron callback: fetch the records created since the last one mailed
     * and email the owner about each.
     *
     * Each type (appointments, requests, feedback) keeps its own cursor: the
     * created_at of the newest record handled. A list the API could not return
     * leaves its cursor where it was, so its records are mailed on the next run
     * (before, the shared "last check" moved on and they were never mailed).
     * Records are read page by page until the cursor, not just the 20 newest,
     * and mailed oldest first; the cursor stops before a mail wp_mail() did not
     * accept, which is tried again next run (for a day, then skipped).
     */
    public function check_and_notify(): void
    {
        $options = AlphaRecall_Settings::get_options();
        $tenant_id = (int) ($options["tenant_id"] ?? 0);
        if (!$tenant_id) {
            return;
        }

        $ts = $options["tenant_settings"] ?? [];
        $enabled = [
            "appointments" => !empty($ts["email_notify_appointments"]),
            "submissions" => !empty($ts["email_notify_submissions"]),
            "feedback" => !empty($ts["email_notify_feedback"]),
        ];

        if (!in_array(true, $enabled, true)) {
            // All disabled: start again from "now" when one is switched back on.
            if (get_option(self::CURSORS_OPTION, false) !== false) {
                delete_option(self::CURSORS_OPTION);
            }
            return;
        }

        $now = self::moment(gmdate("Y-m-d\TH:i:s\Z"));
        $legacy = self::moment((string) get_option(self::LAST_CHECK_OPTION, ""));
        $cursors = get_option(self::CURSORS_OPTION, []);
        $cursors = is_array($cursors) ? $cursors : [];
        if ($legacy === "" && !$cursors) {
            // First run — start from now, don't flood with old records
            update_option(self::CURSORS_OPTION, array_fill_keys(array_keys($enabled), $now), false);
            return;
        }

        $client = AlphaRecall_Client::get_instance();
        $recipients = $this->get_recipients($ts);
        if (empty($recipients)) {
            return;
        }

        $fetchers = [
            "appointments" => static fn(int $limit, int $offset) => $client->list_appointments($tenant_id, $limit, $offset),
            "submissions" => static fn(int $limit, int $offset) => $client->list_contact_submissions($tenant_id, ["limit" => $limit, "offset" => $offset]),
            "feedback" => static fn(int $limit, int $offset) => $client->list_feedback($tenant_id, ["limit" => $limit, "offset" => $offset]),
        ];
        $senders = [
            "appointments" => "send_appointment_email",
            "submissions" => "send_submission_email",
            "feedback" => "send_feedback_email",
        ];
        $give_up_before = self::moment(gmdate("Y-m-d\TH:i:s\Z", time() - self::RETRY_FOR_SECONDS));

        foreach ($enabled as $type => $on) {
            $cursor = (string) ($cursors[$type] ?? "") ?: ($legacy ?: $now);
            if (!$on) {
                // Switched off: nothing to catch up on when it is switched back on.
                $cursors[$type] = $now;
                continue;
            }
            $items = $this->fetch_since($fetchers[$type], $cursor);
            if ($items === null) {
                continue; // The API failed: same cursor next run.
            }
            foreach ($items as [$created, $item]) {
                if (!$this->{$senders[$type]}($recipients, $item, $ts) && $created >= $give_up_before) {
                    break; // Not sent: this one and the newer ones next run.
                }
                $cursor = $created;
            }
            $cursors[$type] = $cursor;
        }

        update_option(self::CURSORS_OPTION, $cursors, false);
        delete_option(self::LAST_CHECK_OPTION);
    }

    /**
     * The records of one list created after $cursor, oldest first, as
     * [moment, record] pairs; null when the API did not answer. The API lists
     * newest first, so pages are read until one reaches the cursor.
     *
     * @param callable(int, int): (array|WP_Error) $fetch
     */
    private function fetch_since(callable $fetch, string $cursor): ?array
    {
        $found = [];
        for ($page = 0; $page < self::MAX_PAGES; $page++) {
            $result = $fetch(self::PAGE_SIZE, $page * self::PAGE_SIZE);
            if (is_wp_error($result) || !is_array($result)) {
                return null;
            }
            $items = array_is_list($result) ? $result : (array) ($result["items"] ?? []);
            $reached = false;
            foreach ($items as $item) {
                $created = is_array($item) ? self::moment((string) ($item["created_at"] ?? "")) : "";
                if ($created === "") {
                    continue;
                }
                if ($created <= $cursor) {
                    $reached = true;
                    continue;
                }
                $found[] = [$created, $item];
            }
            if ($reached || count($items) < self::PAGE_SIZE) {
                break;
            }
        }
        usort($found, static fn(array $a, array $b): int => strcmp($a[0], $b[0]));
        return $found;
    }

    /**
     * A timestamp as UTC "Y-m-d\TH:i:s.u", which sorts and compares as text;
     * "" when it does not parse. A time without a zone is UTC (the API's).
     */
    private static function moment(string $value): string
    {
        if (trim($value) === "") {
            return "";
        }
        try {
            $time = new DateTimeImmutable($value, new DateTimeZone("UTC"));
        } catch (\Exception $e) {
            return "";
        }
        return $time->setTimezone(new DateTimeZone("UTC"))->format("Y-m-d\TH:i:s.u");
    }

    private function get_recipients(array $ts): array
    {
        $override = trim($ts["notification_emails"] ?? "");
        if ($override) {
            return array_filter(array_map("trim", explode(",", $override)));
        }
        $admin_email = get_option("admin_email", "");
        return $admin_email ? [$admin_email] : [];
    }

    private function site_name(): string
    {
        return wp_specialchars_decode(get_bloginfo("name"), ENT_QUOTES);
    }

    /**
     * The e-mails' words, in the language the owner picked for the assistant
     * (tenant_settings.response_language: Italian unless it is English).
     */
    private const STRINGS = [
        "it" => [
            "visitor" => "Visitatore",
            "anonymous" => "Anonimo",
            "appointment_subject" => "[%s] Nuovo appuntamento: %s",
            "appointment_title" => "Nuova richiesta di appuntamento",
            "submission_subject" => "[%s] Nuova richiesta (%s): %s",
            "submission_title" => "Nuova richiesta: %s",
            "feedback_subject" => "[%s] Nuovo feedback: %s",
            "feedback_title" => "Hai un nuovo feedback",
            "name" => "Nome",
            "email" => "E-mail",
            "phone" => "Telefono",
            "when" => "Quando",
            "preferred_time" => "Orario preferito",
            "status" => "Stato",
            "type" => "Tipo",
            "subject" => "Oggetto",
            "message" => "Messaggio",
            "service_description" => "Richiesta",
            "service_type" => "Servizio",
            "budget_range" => "Budget",
            "timeline" => "Tempi",
            "company" => "Azienda",
            "from" => "Da",
            "rating" => "Valutazione",
            "comment" => "Commento",
            "category" => "Categoria",
            "open" => "Apri in AlphaRecall",
            "type_inquiry" => "contatto",
            "type_callback" => "richiamata",
            "type_quote" => "preventivo",
            "type_job_application" => "candidatura",
            "status_scheduled" => "programmato",
            "status_pending" => "in attesa",
            "status_confirmed" => "confermato",
            "status_cancelled" => "annullato",
        ],
        "en" => [
            "visitor" => "Visitor",
            "anonymous" => "Anonymous",
            "appointment_subject" => "[%s] New appointment: %s",
            "appointment_title" => "New appointment request",
            "submission_subject" => "[%s] New request (%s): %s",
            "submission_title" => "New request: %s",
            "feedback_subject" => "[%s] New feedback: %s",
            "feedback_title" => "You have new feedback",
            "name" => "Name",
            "email" => "Email",
            "phone" => "Phone",
            "when" => "When",
            "preferred_time" => "Preferred time",
            "status" => "Status",
            "type" => "Type",
            "subject" => "Subject",
            "message" => "Message",
            "service_description" => "Request",
            "service_type" => "Service",
            "budget_range" => "Budget",
            "timeline" => "Timeline",
            "company" => "Company",
            "from" => "From",
            "rating" => "Rating",
            "comment" => "Comment",
            "category" => "Category",
            "open" => "Open in AlphaRecall",
            "type_inquiry" => "contact",
            "type_callback" => "callback",
            "type_quote" => "quote",
            "type_job_application" => "job application",
            "status_scheduled" => "scheduled",
            "status_pending" => "pending",
            "status_confirmed" => "confirmed",
            "status_cancelled" => "cancelled",
        ],
    ];

    /** "it" or "en", from the assistant's response language. */
    private static function language(array $ts): string
    {
        return str_starts_with(strtolower((string) ($ts["response_language"] ?? "it")), "en") ? "en" : "it";
    }

    private static function t(string $lang, string $key): string
    {
        return self::STRINGS[$lang][$key] ?? $key;
    }

    /** The word for a record's type or status ("type", "inquiry"); one it does not know stays as it is. */
    private static function value(string $lang, string $kind, string $value): string
    {
        return self::STRINGS[$lang][$kind . "_" . $value] ?? $value;
    }

    /** The words of a date, for appointment_when(): the e-mail's language is the assistant's, not WordPress's. */
    private const DAYS_IT = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
    private const MONTHS_IT = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

    /**
     * When the appointment is, as a person reads it ("mercoledì 23 dicembre
     * 2026, 11:30"): starts_at, or a timeslot the assistant wrote as an ISO
     * time, in the booking's timezone (the site's without one). A timeslot in
     * words ("lunedì mattina") stays as it is.
     */
    private static function appointment_when(string $lang, array $item): string
    {
        $timeslot = (string) ($item["timeslot"] ?? "");
        foreach ([(string) ($item["starts_at"] ?? ""), $timeslot] as $value) {
            if (!preg_match('/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/', $value)) {
                continue;
            }
            try {
                $zone = new DateTimeZone((string) ($item["timezone"] ?? ""));
            } catch (\Exception $e) {
                $zone = wp_timezone();
            }
            try {
                $time = (new DateTimeImmutable($value, $zone))->setTimezone($zone);
            } catch (\Exception $e) {
                continue;
            }
            if ($lang === "en") {
                return $time->format("l j F Y, H:i");
            }
            return self::DAYS_IT[(int) $time->format("w")] . $time->format(" j ")
                . self::MONTHS_IT[(int) $time->format("n") - 1] . $time->format(" Y, H:i");
        }
        return $timeslot;
    }

    private function send_appointment_email(array $to, array $item, array $ts): bool
    {
        $lang = self::language($ts);
        $user_info = $item["user_info"] ?? [];
        $name = (string) ($user_info["name"] ?? $user_info["full_name"] ?? self::t($lang, "visitor"));
        $email = (string) ($user_info["email"] ?? "");
        $phone = (string) ($user_info["phone"] ?? "");
        $site = $this->site_name();

        $subject = $this->safe_subject(sprintf(self::t($lang, "appointment_subject"), $site, $name));
        $body = $this->build_html(
            $lang,
            self::t($lang, "appointment_title"),
            [
                self::t($lang, "name") => esc_html($name),
                self::t($lang, "email") => esc_html($email),
                self::t($lang, "phone") => esc_html($phone),
                self::t($lang, "when") => esc_html(self::appointment_when($lang, $item)),
                self::t($lang, "status") => esc_html(self::value($lang, "status", (string) ($item["status"] ?? "scheduled"))),
            ],
        );

        return $this->send($to, $subject, $body);
    }

    private function send_submission_email(array $to, array $item, array $ts): bool
    {
        $lang = self::language($ts);
        $name = (string) ($item["name"] ?? self::t($lang, "visitor"));
        $email = (string) ($item["email"] ?? "");
        $type = self::value($lang, "type", sanitize_text_field((string) ($item["type"] ?? "inquiry")));
        $message = (string) ($item["message"] ?? "");
        $site = $this->site_name();

        $subject = $this->safe_subject(sprintf(self::t($lang, "submission_subject"), $site, $type, $name));
        $body = $this->build_html(
            $lang,
            sprintf(self::t($lang, "submission_title"), $type),
            [
                self::t($lang, "name") => esc_html($name),
                self::t($lang, "email") => esc_html($email),
                self::t($lang, "phone") => esc_html($item["phone"] ?? ""),
                self::t($lang, "company") => esc_html((string) ($item["company"] ?? "")),
                self::t($lang, "type") => esc_html(ucfirst($type)),
                self::t($lang, "preferred_time") => esc_html((string) ($item["preferred_time"] ?? "")),
                self::t($lang, "subject") => esc_html($item["subject"] ?? ""),
                // A message on several lines (an address, a list of questions) keeps them.
                self::t($lang, "message") => nl2br(esc_html($message)),
                // A quote has no subject or message: what it asks for is here.
                self::t($lang, "service_description") => nl2br(esc_html((string) ($item["service_description"] ?? ""))),
                self::t($lang, "service_type") => esc_html((string) ($item["service_type"] ?? "")),
                self::t($lang, "budget_range") => esc_html((string) ($item["budget_range"] ?? "")),
                self::t($lang, "timeline") => esc_html((string) ($item["timeline"] ?? "")),
            ],
        );

        return $this->send($to, $subject, $body);
    }

    private function send_feedback_email(array $to, array $item, array $ts): bool
    {
        $lang = self::language($ts);
        $name = (string) ($item["name"] ?? $item["email"] ?? self::t($lang, "anonymous"));
        $rating = max(0, min(5, (int) ($item["rating"] ?? 0)));
        $comment = $item["comment"] ?? "";
        $site = $this->site_name();

        // The score is optional: a comment sent without one is not a 0 out of 5.
        $stars = $rating > 0 ? str_repeat("★", $rating) . str_repeat("☆", 5 - $rating) : "";
        $subject = $this->safe_subject(sprintf(self::t($lang, "feedback_subject"), $site, trim($stars . " " . $name)));
        $body = $this->build_html(
            $lang,
            self::t($lang, "feedback_title"),
            [
                self::t($lang, "from") => esc_html($name),
                self::t($lang, "rating") => $stars === "" ? "" : $stars . " (" . $rating . "/5)",
                self::t($lang, "comment") => nl2br(esc_html($comment)),
                self::t($lang, "category") => esc_html($item["category"] ?? ""),
            ],
        );

        return $this->send($to, $subject, $body);
    }

    /** Whether wp_mail() accepted the mail. */
    private function send(array $to, string $subject, string $html_body): bool
    {
        $headers = ["Content-Type: text/html; charset=UTF-8"];
        return (bool) wp_mail($to, $subject, $html_body, $headers);
    }

    /**
     * Remove header delimiters and other control characters before passing
     * untrusted text to wp_mail(). A subject is plain text, never HTML, so no
     * tags are stripped: wp_strip_all_tags() cut a visitor named "<3 Marco" or
     * "Mario <mario@x.it>" at the "<", and the owner could not tell who wrote.
     */
    private function safe_subject(string $subject): string
    {
        $subject = preg_replace('/[\x00-\x1F\x7F]+/', ' ', $subject) ?? '';
        return trim($subject);
    }

    private function build_html(string $lang, string $title, array $fields): string
    {
        $rows = "";
        foreach ($fields as $label => $value) {
            if ($value === "" || $value === null) {
                continue;
            }
            $rows .= sprintf(
                '<tr><td style="padding:6px 12px;font-weight:600;color:#555;white-space:nowrap;vertical-align:top;">%s</td><td style="padding:6px 12px;color:#222;">%s</td></tr>',
                esc_html($label),
                $value,
            );
        }

        $site = esc_html($this->site_name());
        $title = esc_html($title);
        $admin_url = esc_url(admin_url("admin.php?page=alpharecall-conversions&view=elenco"));

        return '<!DOCTYPE html>' . "\n"
            . '<html lang="' . esc_attr($lang) . '">' . "\n"
            . '<head><meta charset="utf-8"></head>' . "\n"
            . '<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;background:#f5f5f5;">' . "\n"
            . '<div style="max-width:560px;margin:24px auto;background:#fff;border-radius:8px;overflow:hidden;border:1px solid #e5e5e5;">' . "\n"
            . '  <div style="background:#171717;padding:16px 20px;">' . "\n"
            . '    <h2 style="margin:0;color:#fff;font-size:16px;">' . $title . '</h2>' . "\n"
            . '    <p style="margin:4px 0 0;color:#999;font-size:12px;">' . $site . '</p>' . "\n"
            . '  </div>' . "\n"
            . '  <div style="padding:16px 8px;">' . "\n"
            . '    <table style="width:100%;border-collapse:collapse;font-size:14px;">' . $rows . '</table>' . "\n"
            . '  </div>' . "\n"
            . '  <div style="padding:12px 20px;border-top:1px solid #e5e5e5;text-align:center;">' . "\n"
            . '    <a href="' . $admin_url . '" style="display:inline-block;padding:8px 20px;background:#171717;color:#fff;text-decoration:none;border-radius:6px;font-size:13px;">' . esc_html(self::t($lang, "open")) . '</a>' . "\n"
            . '  </div>' . "\n"
            . '</div>' . "\n"
            . '</body>' . "\n"
            . '</html>' . "\n";
    }
}
