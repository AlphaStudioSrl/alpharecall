<?php
/**
 * After the plugin is activated: where the administrator lands, and the link in the Plugins list.
 *
 * A single activation from the Plugins screen sends the administrator to AlphaRecall once, where the site
 * is connected. Never after a network or bulk activation, and never on a background request.
 */

if (!defined("ABSPATH")) {
    exit;
}

class AlphaRecall_Activation
{
    private const NOTE = "alpharecall_activation_redirect";
    private const PAGE = "admin.php?page=alpharecall";

    public static function register(string $plugin_file): void
    {
        add_action("admin_init", [self::class, "maybe_redirect"]);
        add_filter("plugin_action_links_" . plugin_basename($plugin_file), [self::class, "action_links"]);
    }

    /** Called by the activation hook. */
    public static function note_activation(bool $network_wide): void
    {
        if ($network_wide) {
            delete_transient(self::NOTE);
            return;
        }
        set_transient(self::NOTE, 1, 5 * 60);
    }

    /**
     * The address to send this request to, or null. Takes the note away when it answers, and when
     * the activation was one of several.
     *
     * @param array{can_manage: bool, ajax: bool, cron: bool, network_admin: bool, bulk: bool} $request
     */
    public static function take_redirect(array $request): ?string
    {
        if (!get_transient(self::NOTE)) {
            return null;
        }
        if ($request["bulk"] || $request["network_admin"]) {
            delete_transient(self::NOTE);
            return null;
        }
        if ($request["ajax"] || $request["cron"] || !$request["can_manage"]) {
            return null;
        }
        delete_transient(self::NOTE);
        return admin_url(self::PAGE);
    }

    public static function maybe_redirect(): void
    {
        $target = self::take_redirect([
            "can_manage" => current_user_can("alpharecall_admin"),
            "ajax" => wp_doing_ajax(),
            "cron" => wp_doing_cron(),
            "network_admin" => is_network_admin(),
            // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- WordPress's own flag after a bulk activation; read only.
            "bulk" => isset($_GET["activate-multi"]),
        ]);
        if ($target !== null) {
            wp_safe_redirect($target);
            exit;
        }
    }

    /** @param array<string, string> $links */
    public static function action_links(array $links): array
    {
        $open = '<a href="' . esc_url(admin_url(self::PAGE)) . '">' . esc_html__("Open AlphaRecall", "alpharecall") . "</a>";
        return ["alpharecall_open" => $open] + $links;
    }
}
