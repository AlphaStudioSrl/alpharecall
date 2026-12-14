<?php
/**
 * Platform connection defaults.
 *
 * The values below are empty in the repository and are filled in at release
 * time by scripts/ci/build-plugin-zip.sh. No build carries the platform-wide
 * enrolment secret (S067: anyone holding a client zip could sign for any
 * domain and take its account before the owner installed): every site gets its
 * key by proving control of its own address (POST /tenants/enroll). The zip
 * released to clients (.forgejo/workflows/plugin-release.yml) is marked as a
 * managed install, so it connects on activation with no consent screen; the
 * WordPress.org build (wporg-release.yml) connects after an administrator
 * agrees on the connection screen (includes/class-ar-connect.php). A site run
 * by the platform may still define ALPHARECALL_AUTO_CREATE_SECRET in
 * wp-config.php.
 *
 * Precedence, highest first:
 *   1. a constant defined in wp-config.php  (per-site override, e.g. staging)
 *   2. the baked values in this file        (what ships to clients)
 *   3. an ALPHARECALL_* environment variable
 *   4. the value stored in the settings option
 *
 * Empty values are never defined as constants, because defining a constant to
 * "" would shadow the environment-variable fallback in AlphaRecall_Settings::env_setting().
 */

if (!defined("ABSPATH")) {
    exit;
}

$alpharecall_platform_defaults = [
    "ALPHARECALL_API_BASE" => "https://api.alpharecall.com",
    // "1" in the zip handed to clients: connect on activation (AlphaRecall_Connect::is_managed_install).
    "ALPHARECALL_MANAGED_INSTALL" => "",
    // Self-hosted Protomaps archive the widget maps draw from (an https URL
    // ending in .pmtiles, served with Range requests and CORS for the sites).
    "ALPHARECALL_MAP_PMTILES_URL" => "https://api.alpharecall.com/maps/italy.pmtiles",
];

foreach ($alpharecall_platform_defaults as $alpharecall_key => $alpharecall_value) {
    if ($alpharecall_value !== "" && !defined($alpharecall_key)) {
        define($alpharecall_key, $alpharecall_value); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.VariableConstantNameFound -- every key above is ALPHARECALL_*.
    }
}

unset($alpharecall_platform_defaults, $alpharecall_key, $alpharecall_value);
