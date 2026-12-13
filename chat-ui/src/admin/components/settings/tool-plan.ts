import type { LicenseTier } from "@/admin/lib/config";

/**
 * The tools the Base plan does not have: `TOOL_MIN_TIER` in app/main.py (Performance and up), less the
 * hidden events tools. tests/unit/test_tool_plan_parity.py keeps the two lists equal.
 */
export const PERFORMANCE_TOOLS: ReadonlySet<string> = new Set([
  "quote_request",
  "faq_search",
  "coupon_check",
  "order_lookup",
  "order_request",
  "cart_link",
]);

/**
 * Whether the site's plan lacks the tool, so the chat never offers it whatever its switch says
 * (`resolve_requested_tools`). Only Base: the free trial has every tool below Business (`TRIAL_TOOL_TIER`).
 */
export function toolLocked(tool: string, tier: LicenseTier | undefined): boolean {
  return tier === "pro" && PERFORMANCE_TOOLS.has(tool);
}
