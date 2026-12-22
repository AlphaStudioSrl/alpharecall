import { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { cn } from "@/admin/lib/utils";
import { ArrowRight, Loader2, ExternalLink, CheckCircle2, AlertCircle } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { apiFetch, ApiRequestError, errorText } from "@/admin/lib/api";
import { PurchaseCodeDialog, type CheckoutOutcome } from "./purchase-code-dialog";
import { publishPlanUsage } from "@/admin/lib/plan-usage";
import { formatDayTime, formatPayment } from "@/admin/lib/format";
import { formatDate as formatDayWithYear } from "@/admin/lib/datetime";
import { interpolate, plural } from "@/admin/lib/i18n";
import { toast } from "sonner";
import { PageHead, Tag, Group, Row } from "@/admin/components/shared/kit";
import { pricingQuotaCopy } from "./pricing-copy";
import { bestYearlySavingPercent, money, planAdvantage, yearlySaving, projectedReplies } from "./plan-advantage";
import "../settings/impostazioni.css";
import "../shared/plan-lock.css"; // the plan a lock asked for

function isSafeUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password &&
      (!parsed.port || parsed.port === "443") &&
      (parsed.hostname === "polar.sh" || parsed.hostname.endsWith(".polar.sh"));
  } catch {
    return false;
  }
}

/**
 * Whether a failed billing request used its request ID up, so the next try
 * needs a new one. A refusal (400, 402, 403, 422) did. So did a 409 that says
 * the ID is finished: the checkout it made has closed ("no longer open"), the
 * provider rejected the operation ("Start a new request"), the subscription
 * changed under it ("Refresh billing status") or the ID belongs to another
 * request. Kept, the same ID got the same 409 at every later try in that tab.
 * Every other 409 ("not confirmed yet", "Retry the original request") must
 * retry with the same ID. The plugin marks a finished ID with a code, since it
 * does not pass the API's words on.
 */
export function billingRequestSpent(error: unknown): boolean {
  const status = error instanceof Error && "status" in error ? Number(error.status) : 0;
  if ([400, 402, 403, 422].includes(status)) return true;
  if (status !== 409 || !(error instanceof Error)) return false;
  return ("code" in error && error.code === "billing_request_spent")
    || /no longer open|start a new request|refresh billing status|different operation/i.test(error.message);
}

type PricingPlan = {
  name: string;
  tier: string;
  tagline: string;
  price: string;
  priceNote?: string;
  period: string;
  highlight?: string;
  features: string[];
  recommended: boolean;
};

type BillingPlan = {
  tier: string;
  product_id?: string;
  price: number;
  price_cents?: number;
  currency: string;
  messages: number;
  available: boolean;
  billing_interval?: string | null;
};

type BillingPlansResponse = {
  plans: BillingPlan[];
  polar_configured: boolean;
  environment?: string;
};

type CheckoutResponse = {
  id: string;
  url: string;
};

type PortalResponse = {
  url: string;
};

type Subscription = {
  tier: string;
  // Newer backends resolve expired/future licenses before exposing this tier.
  effective_tier?: string;
  status: string;
  billing_interval?: string | null;
  has_subscription?: boolean;
  has_customer?: boolean;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  trial_end: string | null;
  trial_expired: boolean;
  polar_configured: boolean;
  environment?: string;
  dispute_hold?: boolean;
  /** A failed renewal still covered by the grace days (POLAR_PAYMENT_GRACE_DAYS): when the plan is lost. */
  payment_failed?: boolean;
  payment_grace_until?: string | null;
  pending_update?: { plan: string; billing_interval: string; applies_at: string } | null;
  /** The site never bought a plan: its first checkout needs the e-mail code (app/purchase_approval.py). */
  first_purchase?: boolean;
  purchase_code_required?: boolean;
};

/** The API's refusal of a first checkout without an e-mail code approval. */
export const PURCHASE_CODE_REQUIRED = "purchase_code_required";

type OrderRow = {
  id: string;
  amount: number;
  currency: string;
  status: string;
  created_at: string;
  refunded_amount?: number;
  refunded_tax_amount?: number;
};

const TIER_ORDER = ["free", "pro", "business", "enterprise"];

export function UpgradePage() {
  const { upgradeUrl, t, lang, settings: appSettings, licenseTier, refreshLicenseTier, currentUser } = useApp();
  const quotaCopy = pricingQuotaCopy[lang];

  const [polarConfigured, setPolarConfigured] = useState(false);
  const [billingPlans, setBillingPlans] = useState<BillingPlan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [showBillingSuccess, setShowBillingSuccess] = useState(false);

  // Subscription + orders state
  const [sub, setSub] = useState<Subscription | null>(null);
  const [loadingSub, setLoadingSub] = useState(true);
  const [subError, setSubError] = useState(false);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [ordersState, setOrdersState] = useState<"loading" | "ready" | "error">("loading");
  const [reactivateLoading, setReactivateLoading] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [changePlanLoading, setChangePlanLoading] = useState<string | null>(null);
  const [billingInterval, setBillingInterval] = useState<"month" | "year">("month");
  const initializedInterval = useRef(false);
  const billingStateVersion = useRef(0);
  const checkoutRequests = useRef<Record<string, string>>({});
  const [confirmPlan, setConfirmPlan] = useState<string | null>(null);
  // What the dialog last asked: it stays drawn while the dialog fades out, when `confirmPlan` is already null.
  const confirmShown = useRef({ target: "", text: "billing.confirmUpgrade" });
  const [confirmingCheckout, setConfirmingCheckout] = useState(false);
  const [checkoutNotice, setCheckoutNotice] = useState<"waiting" | "expired" | null>(null);
  const requestScope = `${window.location.pathname}:${appSettings?.tenant_id || "site"}`;
  const operationId = useCallback((kind: string, plan: string, interval: string, clear = false) => {
    const key = `ar-billing:${requestScope}:${kind}:${plan}:${interval}`;
    if (clear) {
      delete checkoutRequests.current[key];
      try { sessionStorage.removeItem(key); } catch { /* unavailable storage */ }
      return "";
    }
    if (!checkoutRequests.current[key]) {
      try { checkoutRequests.current[key] = sessionStorage.getItem(key) || ""; } catch { /* use memory */ }
      checkoutRequests.current[key] ||= crypto.randomUUID();
      try { sessionStorage.setItem(key, checkoutRequests.current[key]); } catch { /* use memory */ }
    }
    return checkoutRequests.current[key];
  }, [requestScope]);

  // A plan lock's button (shared/plan-lock.tsx) opens the page with its plan: ?plan=<tier>.
  const [askedPlan] = useState(() => {
    try { return new URLSearchParams(window.location.search).get("plan"); } catch { return null; }
  });

  // Fallback form state (when Polar is not configured)
  const [showForm, setShowForm] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState("");
  const [form, setForm] = useState({ company: "", name: "", email: "", phone: "", notes: "" });
  const [sending, setSending] = useState(false);
  // The form opens under every plan: each press of a plan's button brings it into view, on its first field.
  const [formAsked, setFormAsked] = useState(0);
  const formRef = useRef<HTMLElement>(null);
  const formFirstField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!formAsked) return;
    formRef.current?.scrollIntoView?.({ block: "start" });
    formFirstField.current?.focus({ preventScroll: true });
  }, [formAsked]);

  // A redirect is not payment proof. Ask the backend to verify checkout ownership
  // and canonical subscription state before showing a successful purchase.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkoutId = params.get("checkout_id");
    if (params.get("billing") !== "success" || !checkoutId) return;
    let stopped = false;
    const dropCheckoutParams = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete("billing");
      url.searchParams.delete("checkout_id");
      window.history.replaceState(window.history.state, "", url.toString());
    };
    setConfirmingCheckout(true);
    void (async () => {
      try {
        for (let attempt = 0; attempt < 10 && !stopped; attempt++) {
          const result = await apiFetch<{ confirmed: boolean; status: string; subscription: Subscription }>("/billing/checkout-status", {
            method: "POST", body: JSON.stringify({ checkout_id: checkoutId }),
          });
          if (stopped) return;
          if (result.confirmed) {
            billingStateVersion.current++;
            setSub(result.subscription);
            setShowBillingSuccess(true);
            toast.success(t("billing.success"));
            dropCheckoutParams();
            return;
          }
          if (result.status === "expired") {
            // No confirmation will ever come: say so, and do not ask again at the next reload.
            setCheckoutNotice("expired");
            dropCheckoutParams();
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
        if (!stopped) setCheckoutNotice("waiting");
      } catch {
        if (!stopped) setCheckoutNotice("waiting");
      } finally {
        if (!stopped) setConfirmingCheckout(false);
      }
    })();
    return () => { stopped = true; };
  }, [t]);

  const fetchSub = useCallback(async () => {
    const version = billingStateVersion.current;
    setLoadingSub(true);
    setSubError(false);
    try {
      let fresh = await apiFetch<Subscription>("/billing/subscription", { cache: "no-store" });
      if (fresh.effective_tier == null) {
        // Legacy billing returns the latest raw license (even if it has expired
        // or starts in the future). Quota uses the backend's effective_license
        // resolver, so its tier/trial state is authoritative for those servers.
        const quota = await apiFetch<{ license_tier: string; trial_expired: boolean }>("/quota");
        fresh = { ...fresh, effective_tier: quota.license_tier, trial_expired: quota.trial_expired };
      }
      if (!fresh.effective_tier || !TIER_ORDER.includes(fresh.effective_tier)) throw new Error("Invalid subscription tier");
      if (version !== billingStateVersion.current) return;
      setSub(fresh);
      if (!initializedInterval.current && (fresh.billing_interval === "month" || fresh.billing_interval === "year")) {
        initializedInterval.current = true;
        setBillingInterval(fresh.billing_interval);
      }
    } catch {
      if (version === billingStateVersion.current) {
        setSub(null);
        setSubError(true);
      }
    } finally {
      setLoadingSub(false);
    }
  }, []);

  // Fetch billing plans, subscription and orders on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch<BillingPlansResponse>("/billing/plans");
        if (cancelled) return;
        setPolarConfigured(data.polar_configured);
        setBillingPlans(data.plans || []);
      } catch (err) {
        // Polar endpoints not available - fall back to contact form
        if (import.meta.env.DEV) console.warn("Billing plans fetch error:", err);
        if (!cancelled) setPolarConfigured(false);
      } finally {
        if (!cancelled) setLoadingPlans(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const fetchOrders = useCallback(async () => {
    setOrdersState("loading");
    try {
      const data = await apiFetch<{ orders: OrderRow[] }>("/billing/orders");
      setOrders(data.orders || []);
      setOrdersState("ready");
    } catch {
      setOrdersState("error");
    }
  }, []);

  useEffect(() => {
    void fetchSub();
    void fetchOrders();
  }, [fetchSub, fetchOrders]);

  // The other sections gate features on the app-wide plan (licenseTier, which
  // WordPress caches for an hour and the app checks every few minutes). When
  // billing reports another plan (a confirmed checkout, a plan change, or a
  // webhook since the last check), refresh that copy too, once per plan seen.
  const syncedTier = useRef<string | null>(null);
  useEffect(() => {
    const tier = sub?.effective_tier;
    if (!tier || tier === licenseTier || syncedTier.current === tier) return;
    syncedTier.current = tier;
    // A failed or stale refresh is retried the next time billing reloads.
    void refreshLicenseTier?.().then((fresh) => { if (fresh !== tier) syncedTier.current = null; });
    // `sub` (not just its tier) so every billing reload can retry.
  }, [sub, licenseTier, refreshLicenseTier]);

  // The e-mail code before the first plan: the plan whose dialog is open.
  const [purchaseCodePlan, setPurchaseCodePlan] = useState<string | null>(null);
  // Still named while the dialog fades out.
  const purchaseCodeShown = useRef<string | null>(null);
  if (purchaseCodePlan) purchaseCodeShown.current = purchaseCodePlan;

  const handleCheckout = useCallback(async (tier: string, approvalId?: number): Promise<CheckoutOutcome> => {
    setCheckoutLoading(tier);
    try {
      // The plugin adds the return URL itself (AlphaRecall_Rest::billing_checkout).
      const data = await apiFetch<CheckoutResponse>("/billing/checkout", {
        method: "POST",
        body: JSON.stringify({
          plan: tier,
          billing_interval: billingInterval,
          request_id: operationId("checkout", tier, billingInterval),
          ...(approvalId ? { purchase_approval_id: approvalId } : {}),
        }),
      });

      if (isSafeUrl(data.url)) {
        operationId("checkout", tier, billingInterval, true);
        window.location.href = data.url;
        return "redirect";
      }
      toast.error(t("billing.checkoutError"));
      return "error";
    } catch (error) {
      if (billingRequestSpent(error)) operationId("checkout", tier, billingInterval, true);
      // A first plan the page did not know was one (an older answer of /billing/subscription):
      // the API asks for the e-mail code, so the dialog opens instead of an error.
      if (error instanceof ApiRequestError && error.code === PURCHASE_CODE_REQUIRED) {
        if (!approvalId) setPurchaseCodePlan(tier);
        return "code_required";
      }
      toast.error(errorText(error, t("billing.checkoutError")));
      return "error";
    } finally {
      setCheckoutLoading(null);
    }
  }, [t, billingInterval, operationId]);

  const handlePortal = useCallback(async () => {
    setPortalLoading(true);
    // The tab opens on the click itself: after the request, popup blockers stop it without a word.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const data = await apiFetch<PortalResponse>("/billing/portal", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (isSafeUrl(data.url)) {
        // No tab (blocked all the same): the portal opens here, and its return link comes back to this page.
        (tab ?? window).location.href = data.url;
      } else {
        tab?.close();
        toast.error(t("billing.portalError"));
      }
    } catch {
      tab?.close();
      toast.error(t("billing.portalError"));
    } finally {
      setPortalLoading(false);
    }
  }, [t]);

  const changePlan = async (plan: string, interval = billingInterval) => {
    setChangePlanLoading(plan);
    try {
      const res = await apiFetch<{ mode: string }>("/billing/change-plan", {
        method: "POST",
        body: JSON.stringify({ plan, billing_interval: interval, request_id: operationId("change-plan", plan, interval) }),
      });
      toast.success(t(res.mode === "scheduled" ? "billing.planScheduled" : "billing.planChanged"));
      operationId("change-plan", plan, interval, true);
      setConfirmPlan(null);
      await fetchSub();
    } catch (error) {
      if (billingRequestSpent(error)) operationId("change-plan", plan, interval, true);
      toast.error(errorText(error, t("billing.changeError")));
    } finally {
      setChangePlanLoading(null);
    }
  };

  const handleReactivate = async () => {
    setReactivateLoading(true);
    try {
      await apiFetch("/billing/reactivate", { method: "POST" });
      toast.success(t("billing.reactivated"));
      await fetchSub();
    } catch (error) {
      toast.error(errorText(error, t("billing.reactivateError")));
    } finally {
      setReactivateLoading(false);
    }
  };

  const handleCancelConfirm = async () => {
    setCancelLoading(true);
    try {
      await apiFetch("/billing/cancel", { method: "POST" });
      toast.success(t("billing.subscriptionCanceled"));
      setCancelDialogOpen(false);
      await fetchSub();
    } catch (error) {
      toast.error(errorText(error, t("billing.cancelError")));
    } finally {
      setCancelLoading(false);
    }
  };

  const handleUpgradeClick = (tier: string, planName: string) => {
    // The one-time trial is not a selectable downgrade product. Subscription
    // cancellation remains in the current plan's management controls.
    if (tier === "free") return;
    if (polarConfigured) {
      // All three paid plans (pro=Base, business=Performance, enterprise=Business) are purchasable
      if (hasSubscription) {
        setConfirmPlan(tier);
      } else if (sub?.purchase_code_required) {
        // Owner (Italian legal checklist): the first plan's payment starts after an e-mail code.
        setPurchaseCodePlan(tier);
      } else {
        void handleCheckout(tier);
      }
    } else {
      // Fallback: show contact form when Polar is not configured
      setSelectedPlan(planName);
      setShowForm(true);
      setFormAsked((n) => n + 1);
    }
  };

  const handleSubmit = async () => {
    setSending(true);
    try {
      await apiFetch("/upgrade-request", {
        method: "POST",
        body: JSON.stringify({ ...form, plan: selectedPlan }),
      });
      toast.success(t("plans.upgradeSent"));
      setShowForm(false);
    } catch {
      window.open(upgradeUrl, "_blank", "noopener,noreferrer");
      toast.info(t("toast.upgradeRedirected"));
    } finally {
      setSending(false);
    }
  };

  // Never derive entitlement from the WP settings' cached plan. A backend
  // effective tier also takes precedence over the raw license's status/tier.
  const activeTier = sub?.effective_tier ?? null;
  const activeTierIndex = activeTier ? TIER_ORDER.indexOf(activeTier) : -1;
  const isFreeTier = activeTier === "free";
  // The plan a lock asked for, once the plan in use is known: a paid plan other than that one.
  const selectedTier = askedPlan && activeTier && askedPlan !== "free" && askedPlan !== activeTier && TIER_ORDER.includes(askedPlan)
    ? askedPlan : null;
  useEffect(() => {
    if (!selectedTier) return;
    document.querySelector(`.ars-plan[data-plan-tier="${selectedTier}"]`)?.scrollIntoView?.({ block: "center" });
  }, [selectedTier]);
  // Legacy responses predate the explicit flags. A paid billing period was
  // their subscription signal; an explicit backend false always wins.
  const hasSubscription = Boolean(sub && (sub.has_subscription ??
    (activeTier !== "free" && Boolean(sub.current_period_end))));
  const hasCustomer = Boolean(sub && (sub.has_customer ?? hasSubscription));
  // Polar closed the subscription after the failed payment and the grace days
  // still run: the current plan can be bought again to keep it.
  const dunningEnded = Boolean(sub?.payment_grace_until) && !hasSubscription;
  const canCancel = hasSubscription && ["active", "trialing", "past_due"].includes(sub?.status || "") && Boolean(sub?.polar_configured);
  const frequencyLabel = (interval?: string | null) => {
    if (interval === "month" || interval === "monthly") return t("billing.monthly");
    if (interval === "year" || interval === "yearly") return t("billing.yearly");
    return "";
  };
  const currentFrequency = frequencyLabel(sub?.billing_interval);
  /** The change waiting for the renewal: another plan with its billing, or the same plan billed the other way. */
  const pendingText = (pending: NonNullable<Subscription["pending_update"]>) => {
    const frequency = frequencyLabel(pending.billing_interval).toLowerCase();
    const date = formatDayTime(pending.applies_at);
    if (pending.plan === activeTier && frequency) return interpolate(t("billing.pendingFrequency"), { date, frequency });
    const plan = t(`plans.${pending.plan}`);
    return interpolate(t("billing.pendingPlan"), { date, plan: frequency ? `${plan} (${frequency})` : plan });
  };

  const plans: PricingPlan[] = [
    {
      name: t("plans.free"),
      tier: "free",
      tagline: t("plans.freeTagline"),
      price: "€0",
      period: "",
      features: [quotaCopy.free.messages, t("plans.freeFeat4"), quotaCopy.free.pages, quotaCopy.free.pdf, t("plans.freeFeat2"), t("plans.freeFeat3")],
      recommended: false,
    },
    {
      name: t("plans.pro"),
      tier: "pro",
      tagline: t("plans.proTagline"),
      price: "€59",
      period: t("billing.perMonth"),
      features: [quotaCopy.pro.messages, quotaCopy.pro.pages, t("plans.baseFeat6"), t("plans.baseFeat7"), quotaCopy.pro.pdf, t("plans.baseFeat2")],
      recommended: false,
    },
    {
      name: t("plans.business"),
      tier: "business",
      tagline: t("plans.businessTagline"),
      price: "€129",
      period: t("billing.perMonth"),
      features: [quotaCopy.business.messages, quotaCopy.business.pages, quotaCopy.business.pdf, t("plans.performanceFeat2"), t("plans.performanceFeat5")],
      recommended: true,
    },
    {
      name: t("plans.enterprise"),
      tier: "enterprise",
      tagline: t("plans.enterpriseTagline"),
      price: "€289",
      period: t("billing.perMonth"),
      features: [quotaCopy.enterprise.messages, quotaCopy.enterprise.pages, t("plans.businessFeat4"), t("plans.businessFeat3"), t("plans.businessFeat2"), quotaCopy.enterprise.pdf],
      recommended: false,
    },
  ];

  // Override prices from billing API if available (prefer price_cents; fall back to legacy price field)
  if (billingPlans.length > 0) {
    for (const plan of plans) {
      const bp = billingPlans.find((b) => b.tier === plan.tier && (b.billing_interval || "month") === billingInterval);
      if (bp) {
        const cents = bp.price_cents ?? bp.price;
        // The price as it is charged: cents are shown when it has them.
        if (cents > 0) plan.price = money(cents, bp.currency, lang);
        if (["year", "yearly"].includes(bp.billing_interval || "")) plan.period = t("billing.perYear");
      }
    }
  }

  const bestSaving = bestYearlySavingPercent(billingPlans);

  // Trial days remaining
  const trialDays = sub?.tier === activeTier && sub?.trial_end && !sub.trial_expired
    ? Math.ceil((new Date(sub.trial_end).getTime() - Date.now()) / 86400000)
    : 0;
  const trialDaysRemaining = trialDays > 0 ? trialDays : null;


  // Usage meter: the messages counted against the plan (GET /quota).
  const [quota, setQuota] = useState<QuotaUsage | null>(null);
  const [quotaError, setQuotaError] = useState(false);
  const [quotaLoading, setQuotaLoading] = useState(false);
  // What the month will use at this pace: a smaller plan is judged by it, never by its price (plan-advantage.ts).
  const projected = quota
    ? projectedReplies({ used: Math.max(0, quota.monthly_used || 0), lifetime: quota.quota?.message_period === "lifetime" || quota.license_tier === "free" })
    : null;
  const fetchQuota = useCallback(async () => {
    setQuotaLoading(true);
    try {
      const q = await apiFetch<QuotaUsage>("/quota", { cache: "no-store" });
      publishPlanUsage(q);
      if (typeof q?.monthly_allowance === "number") setQuota(q);
      setQuotaError(false);
    } catch {
      setQuotaError(true);
    } finally {
      setQuotaLoading(false);
    }
  }, []);
  useEffect(() => { void fetchQuota(); }, [fetchQuota]);
  const [showAllFeatures, setShowAllFeatures] = useState(false);

  const locale = lang === "en" ? "en-GB" : "it-IT";
  const longDate = (iso: string) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(date);
  };
  const headSubtitle = loadingSub
    ? t("messages.loading")
    : [
        activeTier ? t(`plans.${activeTier}`) : null,
        trialDaysRemaining !== null
          // On the free trial the plan's own name already says "Prova gratuita".
          ? isFreeTier
            ? plural(t, "planPage.daysLeftOne", "planPage.daysLeft", trialDaysRemaining, { days: trialDaysRemaining })
            : plural(t, "planPage.trialDaysOne", "planPage.trialDays", trialDaysRemaining, { days: trialDaysRemaining })
          : sub?.cancel_at_period_end && sub.current_period_end
          ? interpolate(t("planPage.endsOn"), { date: longDate(sub.current_period_end) })
          : hasSubscription && sub?.current_period_end && !sub.payment_grace_until  // the renewal just failed
          ? interpolate(t("planPage.renewsOn"), { date: longDate(sub.current_period_end) })
          : null,
      ].filter(Boolean).join(" · ");
  const lastOrder = orders[0];
  // The plan change being confirmed. As on the server (POST /billing/change-plan), a smaller plan and yearly to
  // monthly wait for the renewal; anything else is charged at once.
  const confirmTarget = plans.find((plan) => plan.tier === confirmPlan);
  if (confirmPlan) {
    confirmShown.current = {
      target: confirmTarget
        ? interpolate(t("billing.confirmPlanTarget"), { plan: confirmTarget.name, price: `${confirmTarget.price}${confirmTarget.period}` })
        : "",
      text: TIER_ORDER.indexOf(confirmPlan) < activeTierIndex || (sub?.billing_interval === "year" && billingInterval === "month")
        ? "billing.confirmDowngrade"
        : sub?.billing_interval === "month" && billingInterval === "year"
        ? "billing.confirmYearly"
        : "billing.confirmUpgrade",
    };
  }
  const isAnyLoading = checkoutLoading !== null || changePlanLoading !== null || cancelLoading || reactivateLoading;

  return (
    <div className="ars-page ark-split">
      <PageHead title={t("nav.leaves.impostazioni.piano")} subtitle={headSubtitle} actions={sub?.environment === "sandbox" ? <Tag tone="warn">{t("billing.sandbox")}</Tag> : undefined} />

      {(confirmingCheckout || checkoutNotice) && (
        <p role="status" className="ars-alert">
          {confirmingCheckout && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          <span>{t(checkoutNotice === "expired" ? "billing.checkoutExpired" : "billing.confirmingCheckout")}</span>
        </p>
      )}
      {sub?.dispute_hold && <p role="alert" className="ars-alert ars-alert-red"><AlertCircle aria-hidden="true" /><span>{t("billing.disputeHold")}</span></p>}
      {sub?.payment_grace_until ? (
        // Card xqi3gshxl61e: the plan stays for the grace days after a failed
        // renewal; say until when, and open the portal to change the card.
        <div role="alert" className="ars-alert ars-alert-warn" data-testid="payment-grace">
          <AlertCircle aria-hidden="true" />
          <div className="ars-alert-body">
            <p>{interpolate(t(sub.status === "past_due" ? "billing.paymentGrace" : "billing.paymentGraceEnded"), { date: longDate(sub.payment_grace_until) })}</p>
            {sub.status === "past_due" && sub.polar_configured && (
              <div>
                <Button variant="secondary" size="sm" onClick={() => void handlePortal()} disabled={portalLoading}>
                  {portalLoading ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <ExternalLink className="size-3.5" aria-hidden="true" />}
                  {t("billing.updatePaymentMethod")}
                </Button>
              </div>
            )}
          </div>
        </div>
      ) : sub?.status === "past_due" && <p role="alert" className="ars-alert ars-alert-warn"><AlertCircle aria-hidden="true" /><span>{t("billing.pastDue")}</span></p>}
      {sub?.pending_update && (
        <div role="status" className="ars-alert">
          <div className="ars-alert-body">
            <p>{pendingText(sub.pending_update)}</p>
            <div>
              <Button variant="secondary" size="sm" disabled={!!changePlanLoading || !!sub.cancel_at_period_end || !!sub.dispute_hold}
                onClick={() => activeTier && void changePlan(activeTier, sub.billing_interval === "year" ? "year" : "month")}>{t("billing.keepCurrentPlan")}</Button>
            </div>
          </div>
        </div>
      )}
      {showBillingSuccess && (
        <div className="ars-alert ars-alert-ok">
          <CheckCircle2 aria-hidden="true" />
          <span>{t("billing.success")}</span>
        </div>
      )}
      {subError && (
        <div role="alert" className="ars-alert">
          <AlertCircle aria-hidden="true" />
          <div className="ars-alert-body">
            <p>{t("billing.subscriptionLoadError")}</p>
            <div><Button variant="secondary" size="sm" onClick={() => { void fetchSub(); if (quotaError) void fetchQuota(); }}>{t("billing.retry")}</Button></div>
          </div>
        </div>
      )}

      {quota ? (
        <UsageMeter quota={quota} trialEnd={sub?.trial_end ?? null} locale={locale} />
      ) : loadingSub ? (
        <div className="ars-skel" style={{ height: 116, borderRadius: 20 }} aria-hidden="true" />
      ) : quotaError && !subError ? (
        // With the subscription's own error above, one notice and one "Riprova" do for both.
        <div role="alert" className="ars-alert">
          <AlertCircle aria-hidden="true" />
          <div className="ars-alert-body">
            <p>{t("planPage.usageLoadError")}</p>
            <div>
              <Button variant="secondary" size="sm" onClick={() => void fetchQuota()} disabled={quotaLoading} aria-busy={quotaLoading || undefined}>
                {quotaLoading && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                {t("billing.retry")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <section className="ark-group ark-group-full" aria-labelledby="ar-plans-title">
        <div className="ars-plans-head">
          <h2 id="ar-plans-title" className="ark-section-title">{t("planPage.plans")}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="ars-rule-link" aria-expanded={showAllFeatures} onClick={() => setShowAllFeatures((v) => !v)}>
              {showAllFeatures ? t("planPage.fewerFeatures") : t("planPage.allFeatures")}
            </button>
            <div className="ars-interval" role="group" aria-label={t("billing.frequency")}>
              {(["month", "year"] as const).map((interval) => (
                <button key={interval} type="button" aria-pressed={billingInterval === interval} onClick={() => setBillingInterval(interval)}>
                  {t(interval === "month" ? "billing.monthly" : "billing.yearly")}
                  {interval === "year" && bestSaving > 0 && (
                    <span className="ars-interval-save" title={t("planPage.yearlySavesLabel").replace("{pct}", String(bestSaving))}>
                      <span aria-hidden="true">{t("planPage.yearlySaves").replace("{pct}", String(bestSaving))}</span>
                      <span className="sr-only">{t("planPage.yearlySavesLabel").replace("{pct}", String(bestSaving))}</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
        {/* A subscription that is ending cannot change plan (POST /billing/change-plan): why the buttons are off. */}
        {canCancel && sub?.cancel_at_period_end && <p className="ars-note">{t("billing.reactivateToChange")}</p>}
        <div className="ark-rows ark-on-fill">
          {plans.map((plan) => {
            const isCurrentTier = activeTier === plan.tier;
            const isCurrentPurchase = isCurrentTier && !dunningEnded && (plan.tier === "free" || !sub?.billing_interval || sub.billing_interval === billingInterval);
            // The plan in use, seen at the billing period it is not on.
            const isIntervalSwitch = isCurrentTier && !isCurrentPurchase && !dunningEnded;
            const isLoading = checkoutLoading === plan.tier || changePlanLoading === plan.tier;
            const planTierIndex = TIER_ORDER.indexOf(plan.tier);
            const isUpgrade = activeTier !== null && planTierIndex > activeTierIndex;
            const isDowngrade = activeTier !== null && planTierIndex < activeTierIndex;
            const trialRedeemed = plan.tier === "free" && sub !== null && (sub.trial_expired || activeTier !== "free");
            const billingPlan = billingPlans.find((entry) => entry.tier === plan.tier && (entry.billing_interval || "month") === billingInterval);
            const unavailable = polarConfigured && plan.tier !== "free" && !billingPlan?.available;
            const currentLabel = [t("plans.currentPlan"), plan.tier !== "free" && currentFrequency].filter(Boolean).join(" · ");
            // The catalogue price is not necessarily this customer's price. In
            // particular, never label a yearly subscription with a monthly price.
            const showCataloguePrice = plan.tier === "free" || Boolean(billingPlan) ||
              (!polarConfigured && billingInterval === "month");
            // Only promote the recommended plan when it is actually an upgrade
            // for this tenant: pushing "Più Popolare" with the page's primary
            // CTA at someone it would downgrade steers them the wrong way
            // (card kv0vi3acqmvz).
            const isFeatured = plan.recommended && isUpgrade;
            const ctaLabel = trialRedeemed
              ? t("billing.trialRedeemed")
              : isCurrentTier && dunningEnded
              ? t("plans.resubscribe").replace("{plan}", plan.name)
              : isCurrentPurchase
              ? currentLabel
              : isIntervalSwitch
              ? t(billingInterval === "year" ? "plans.switchToYearly" : "plans.switchToMonthly")
              : plan.tier === "free"
              ? t("plans.free")
              : isDowngrade
              ? t("plans.downgradeTo").replace("{plan}", plan.name)
              : (t("plans.switchTo") || "Passa a {plan}").replace("{plan}", plan.name);
            const ctaDisabled = isCurrentPurchase || isAnyLoading || loadingPlans || loadingSub || subError || unavailable || confirmingCheckout ||
              !!sub?.dispute_hold || (hasSubscription && (!!sub?.cancel_at_period_end || !["active", "trialing"].includes(sub?.status || ""))) ||
              plan.tier === "free";
            const quiet = isCurrentPurchase || trialRedeemed || plan.tier === "free";
            const features = showAllFeatures ? plan.features : plan.features.slice(0, 4);
            // What this plan gives compared with the one in use, and what yearly billing saves: computed
            // from the API's figures (plan-advantage.ts), so a price change needs no new text.
            const advantage = planAdvantage(t, { current: activeTier, target: plan.tier, interval: billingInterval,
              currentInterval: sub?.billing_interval, plans: billingPlans, lang, projected });
            const saving = billingInterval === "year" && !isCurrentTier ? yearlySaving(billingPlans, plan.tier) : null;
            const gains = [advantage, saving && t("planPage.savesPerYear").replace("{amount}", money(saving.cents, saving.currency, lang))].filter(Boolean);

            return (
              <div
                key={plan.tier}
                role="region"
                aria-label={plan.name}
                data-current-plan={isCurrentTier ? "true" : undefined}
                data-selected={plan.tier === selectedTier ? "true" : undefined}
                data-plan-tier={plan.tier}
                className="ars-plan"
              >
                <div className="ars-plan-text">
                  <div className="ars-plan-name">
                    {plan.name}
                    {isCurrentTier && <Tag>{t("planPage.current")}</Tag>}
                    {isFeatured && <Tag tone="accent">{t("plans.popular")}</Tag>}
                  </div>
                  {gains.length > 0 && <span className="ars-plan-gain">{gains.join(" · ")}</span>}
                  <span className="ars-plan-feat">{features.join(" · ")}</span>
                  {isCurrentTier && sub && (
                    <>
                      {/* A paid plan still in its trial; the free trial's days are in the page's subtitle. */}
                      {trialDaysRemaining !== null && !isFreeTier && (
                        <span className="ars-plan-state">{plural(t, "billing.trialBannerOne", "billing.trialBanner", trialDaysRemaining, { days: trialDaysRemaining })}</span>
                      )}
                      {isFreeTier && sub.trial_expired && <span className="ars-plan-state">{t(sub.has_customer && ["canceled", "unpaid"].includes(sub.status)
                        ? "billing.subscriptionEnded" : "billing.trialEnded")}</span>}
                      {canCancel && sub.cancel_at_period_end && (
                        <span className="ars-plan-state">{sub.current_period_end
                          ? t("billing.cancelPending").replace("{date}", formatDayTime(sub.current_period_end))
                          : t("billing.cancellationScheduled")}</span>
                      )}
                      {canCancel && !sub.cancel_at_period_end && !sub.payment_grace_until && sub.current_period_end && trialDaysRemaining === null && (
                        <span className="ars-plan-state">{t("billing.renewsOn").replace("{date}", formatDayTime(sub.current_period_end))}</span>
                      )}
                      {hasCustomer && sub.polar_configured && (
                        <span className="ars-plan-links">
                          <button type="button" onClick={() => void handlePortal()} disabled={portalLoading || loadingSub}>
                            {portalLoading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ExternalLink aria-hidden="true" />}
                            {t("billing.manageSubscription")}
                          </button>
                        </span>
                      )}
                    </>
                  )}
                </div>
                <span className="ars-plan-price">
                  {showCataloguePrice ? (
                    <>
                      <b>{plan.price}</b>
                      {plan.period && <span>{plan.period}</span>}
                    </>
                  ) : (
                    <b>{currentFrequency}</b>
                  )}
                </span>
                <div className="ars-plan-cta">
                  <Button
                    // The plan a lock asked for leads; otherwise the recommended upgrade does.
                    variant={(selectedTier ? plan.tier === selectedTier : isFeatured) || (isCurrentTier && dunningEnded) ? "default" : "secondary"}
                    // A redeemed trial is a disabled button like the other plans' buttons (same
                    // box, same line), not loose text; only the current plan's label stays quiet.
                    className={cn(quiet && !trialRedeemed && "ars-plan-cta-quiet", trialRedeemed && "ars-plan-cta-used", isIntervalSwitch && "ars-plan-cta-end")}
                    aria-label={isCurrentPurchase && !trialRedeemed ? `${currentLabel}: ${plan.name}` : undefined}
                    disabled={ctaDisabled}
                    onClick={() => !isCurrentPurchase && handleUpgradeClick(plan.tier, plan.name)}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        {t("billing.redirecting")}
                      </>
                    ) : loadingSub ? (
                      <><Loader2 className="size-3.5 animate-spin" />{t("messages.loading")}</>
                    ) : (isCurrentTier && !isIntervalSwitch) || trialRedeemed ? (
                      ctaLabel
                    ) : unavailable ? (
                      t("billing.planUnavailable")
                    ) : (
                      <>
                        {ctaLabel}
                        {plan.tier !== "free" && <ArrowRight className="size-3.5" />}
                      </>
                    )}
                  </Button>
                  {/* Ending the whole subscription is a button of its own on the current
                      plan: as a small grey link next to the features it went unnoticed. */}
                  {isCurrentTier && sub && canCancel && (sub.cancel_at_period_end ? (
                    <Button variant="secondary" className="ars-plan-cta-end" onClick={() => void handleReactivate()} disabled={isAnyLoading || loadingSub}>
                      {reactivateLoading && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                      {t("billing.reactivate")}
                    </Button>
                  ) : (
                    <Button variant="secondary" className="ars-plan-cta-end" onClick={() => setCancelDialogOpen(true)} disabled={isAnyLoading || loadingSub}>
                      {t("billing.cancelSubscription")}
                    </Button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <p className="ars-faint" style={{ paddingInline: 4 }}>{t("billing.taxExcluded")}</p>
      </section>

      {/* Contact form when online payments are not configured */}
      {showForm && (
        <section ref={formRef} className="ark-box flex flex-col gap-4 scroll-mt-4" aria-labelledby="ar-upgrade-form-title">
          <div className="flex flex-col gap-1">
            <h2 id="ar-upgrade-form-title" className="text-[length:var(--ar-fs-lg)] font-semibold">{t("plans.upgradeFormTitle").replace("{plan}", selectedPlan)}</h2>
            <p className="text-sm text-muted-foreground">{t("plans.upgradeFormSubtitle")}</p>
            {!polarConfigured && !loadingPlans && <p className="text-xs text-muted-foreground">{t("billing.polarNotConfigured")}</p>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ar-upgrade-company">{t("labels.upgradeCompany")}</Label>
              <Input ref={formFirstField} id="ar-upgrade-company" value={form.company} onChange={(e) => setForm((p) => ({ ...p, company: e.target.value }))} placeholder={t("placeholders.upgradeCompany")} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ar-upgrade-name">{t("labels.upgradeName")}</Label>
              <Input id="ar-upgrade-name" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder={t("placeholders.upgradeName")} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ar-upgrade-email">{t("labels.upgradeEmail")} *</Label>
              <Input id="ar-upgrade-email" type="email" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} placeholder={t("placeholders.upgradeEmail")} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ar-upgrade-phone">{t("labels.upgradePhone")}</Label>
              <Input id="ar-upgrade-phone" value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} placeholder={t("placeholders.upgradePhone")} />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="ar-upgrade-notes">{t("plans.upgradeFormHint")}</Label>
              <Textarea id="ar-upgrade-notes" value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} rows={2} placeholder={t("plans.upgradeFormHintPlaceholder")} />
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => void handleSubmit()} disabled={sending || !form.email}>
              {sending ? t("plans.upgradeSending") : t("plans.upgradeSubmit")}
              {!sending && <ArrowRight className="size-3.5" />}
            </Button>
            <Button variant="ghost" onClick={() => setShowForm(false)}>{t("common.cancel")}</Button>
          </div>
        </section>
      )}

      {/* Payments (only when online billing is configured) */}
      {sub?.polar_configured && (
        <Group label={t("planPage.paymentsGroup")}>
          {hasCustomer && (
            <Row label={t("planPage.paymentMethod")} help={t("planPage.paymentMethodDesc")}>
              <Button variant="secondary" onClick={() => void handlePortal()} disabled={portalLoading || loadingSub}>
                {portalLoading && <Loader2 className="size-3.5 animate-spin" />}
                {t("planPage.change")}
              </Button>
            </Row>
          )}
          <Row
            label={t("billing.invoices")}
            description={lastOrder
              ? interpolate(t("planPage.lastPayment"), { date: longDate(lastOrder.created_at), amount: formatPayment(lastOrder.amount, lastOrder.currency) })
              : t(ordersState === "loading" ? "messages.loading" : ordersState === "error" ? "billing.invoicesLoadError" : "billing.noInvoices")}
          >
            {ordersState === "error" && (
              <Button variant="secondary" onClick={() => void fetchOrders()}>{t("billing.retry")}</Button>
            )}
          </Row>
          {orders.length > 0 && (
            <div className="ars-orders" role="table" aria-label={t("billing.invoices")}>
              <div className="sr-only" role="row">
                <span role="columnheader">{t("billing.invoiceDate")}</span>
                <span role="columnheader">{t("billing.invoiceAmount")}</span>
                <span role="columnheader">{t("billing.invoiceStatus")}</span>
              </div>
              {orders.map((order) => (
                <div key={order.id} className="ars-order" role="row">
                  <span role="cell" className="ars-muted ars-order-date" data-testid="order-date">{formatDayWithYear(order.created_at, order.created_at)}</span>
                  {/* One column for every row's amount (the list is a subgrid), so the refund row lines up. */}
                  <span role="cell" className="ars-order-amount" data-testid="order-amount">
                    <span>{formatPayment(order.amount, order.currency)}</span>
                    {!!order.refunded_amount && <p data-testid="order-refund">{t("billing.refundedAmount")}: {formatPayment((order.refunded_amount || 0) + (order.refunded_tax_amount || 0), order.currency)}</p>}
                  </span>
                  <span role="cell">
                    <Tag tone={order.status === "paid" || order.status === "succeeded" ? "accent" : "mute"}>
                      {["paid", "refunded", "partially_refunded", "pending", "void"].includes(order.status)
                        ? t(`billing.orderStatus.${order.status}`) : order.status}
                    </Tag>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Group>
      )}

      <Dialog open={confirmPlan !== null} onOpenChange={(open) => { if (!open && !changePlanLoading) setConfirmPlan(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("billing.confirmPlanTitle")}</DialogTitle>
            <DialogDescription>
              {confirmShown.current.target && (
                <strong className="mb-1 block font-medium text-foreground">{confirmShown.current.target}</strong>
              )}
              {t(confirmShown.current.text)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmPlan(null)} disabled={!!changePlanLoading}>{t("common.cancel")}</Button>
            <Button onClick={() => confirmPlan && void changePlan(confirmPlan)} disabled={!!changePlanLoading} aria-busy={changePlanLoading ? true : undefined}>
              {changePlanLoading && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {t("billing.confirmPlan")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PurchaseCodeDialog
        open={purchaseCodePlan !== null}
        plan={purchaseCodePlan || "pro"}
        planName={purchaseCodeShown.current ? t(`plans.${purchaseCodeShown.current}`) : ""}
        interval={billingInterval}
        defaultEmail={currentUser?.email || ""}
        t={t}
        onClose={() => setPurchaseCodePlan(null)}
        onApproved={(approvalId) => handleCheckout(purchaseCodePlan || "pro", approvalId)}
      />

      {/* Cancel Subscription Confirm Dialog */}
      <Dialog open={cancelDialogOpen} onOpenChange={(open) => { if (!cancelLoading) setCancelDialogOpen(open); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("billing.cancelConfirmTitle")}</DialogTitle>
            {/* After a failed renewal the period's end is not paid for: no date then. */}
            <DialogDescription>{sub?.current_period_end && !sub.payment_grace_until && sub.status !== "past_due"
              ? interpolate(t("billing.cancelConfirmBodyUntil"), { date: longDate(sub.current_period_end) })
              : t("billing.cancelConfirmBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="ghost" size="sm" onClick={() => setCancelDialogOpen(false)} disabled={cancelLoading}>
              {t("common.cancel")}
            </Button>
            <Button variant="destructive" size="sm" onClick={() => void handleCancelConfirm()} disabled={cancelLoading}>
              {cancelLoading && <Loader2 className="size-3.5 animate-spin" />}
              {t("billing.cancelConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type QuotaUsage = {
  license_tier?: string;
  monthly_allowance?: number;
  monthly_used?: number | null;
  trial_expired?: boolean;
  quota?: { message_period?: string };
};

/**
 * Messages used against the plan, with a projection to the end of the month
 * at the current pace. The paid allowance is a UTC calendar month
 * (app.main._monthly_window); the trial allowance is for life.
 */
function UsageMeter({ quota, trialEnd, locale }: { quota: QuotaUsage; trialEnd: string | null; locale: string }) {
  const { t } = useApp();
  const allowance = Math.max(0, quota.monthly_allowance || 0);
  const used = Math.max(0, quota.monthly_used || 0);
  const lifetime = quota.quota?.message_period === "lifetime" || quota.license_tier === "free";
  // Italian CLDR leaves 4-digit numbers ungrouped ("1284"); counts read better as "1.284".
  // Older engines coerce "always" to true, which is the previous behaviour.
  const num = new Intl.NumberFormat(locale, { useGrouping: "always" } as unknown as Intl.NumberFormatOptions);
  const day = (date: Date) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
  const longDay = (date: Date) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }).format(date);
  const pct = (n: number) => (allowance > 0 ? Math.min(100, (n / allowance) * 100) : 0);

  let tag: { tone: "warn" | "red" | "mute" | "accent"; text: string } | null = null;
  let projectedPct = 0;
  let axis: [string, string] | null = null;

  if (lifetime) {
    if (quota.trial_expired || (allowance > 0 && used >= allowance)) tag = { tone: "red", text: t("planPage.trialOver") };
    else if (trialEnd) {
      const end = new Date(trialEnd);
      if (!Number.isNaN(end.getTime())) tag = { tone: "mute", text: interpolate(t("planPage.trialUntil"), { date: longDay(end) }) };
    }
  } else {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const dayMs = 86_400_000;
    const total = (end.getTime() - start.getTime()) / dayMs;
    const elapsed = Math.max(0.5, (now.getTime() - start.getTime()) / dayMs);
    const rate = used / elapsed;
    const projected = rate * total;
    axis = [day(start), day(end)];
    if (allowance > 0 && used >= allowance) {
      tag = { tone: "red", text: interpolate(t("planPage.usedUp"), { date: longDay(end) }) };
    } else if (allowance > 0 && rate > 0 && projected > allowance) {
      const runOut = new Date(start.getTime() + (allowance / rate) * dayMs);
      tag = { tone: "warn", text: interpolate(t("planPage.runsOut"), { date: longDay(runOut) }) };
      projectedPct = 100;
    } else if (used > 0) {
      tag = { tone: "mute", text: interpolate(t("planPage.onPace"), { n: num.format(Math.round(projected)) }) };
      projectedPct = pct(projected);
    }
  }
  const usedPct = pct(used);
  const full = allowance > 0 && used >= allowance;

  return (
    <section className="ars-usage" aria-label={t("planPage.usage")}>
      <div className="ars-usage-top">
        <span className="ark-big">{num.format(used)}</span>
        <span className="ars-muted">
          {interpolate(t(lifetime ? "planPage.ofTrial" : "planPage.ofMonth"), { n: num.format(allowance) })}
        </span>
        {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
      </div>
      <div
        className="ars-meter"
        role="progressbar"
        aria-label={t("planPage.usage")}
        aria-valuemin={0}
        aria-valuemax={allowance}
        aria-valuenow={Math.min(used, allowance)}
        aria-valuetext={interpolate(t(lifetime ? "planPage.ofTrial" : "planPage.ofMonth"), { n: num.format(allowance) }).replace(/^/, `${num.format(used)} `)}
      >
        {projectedPct > usedPct && <em style={{ left: `${usedPct}%`, width: `${projectedPct - usedPct}%` }} />}
        <i className={full ? "ars-meter-full" : undefined} style={{ width: `${usedPct}%` }} />
      </div>
      {axis && (
        <div className="ars-usage-axis">
          <span>{axis[0]}</span>
          <span>{axis[1]}</span>
        </div>
      )}
    </section>
  );
}
