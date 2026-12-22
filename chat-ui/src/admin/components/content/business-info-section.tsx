import { useEffect, useState, useMemo, useRef } from "react";
import { toast } from "sonner";
import { hhmm, nowIn, parseHours, type Range } from "@/lib/opening-hours";
import { dayProblem, readDay, writeDay, type DayHours } from "@/admin/lib/week-hours";
import { HoursEditor, hoursProblemKey } from "@/admin/components/content/hours-editor";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { MapPin, Phone, Mail, Copy } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { useSettings } from "@/admin/hooks/use-settings";
import { InlineSelect } from "@/admin/components/shared/inline-select";
import { PageHead, Status } from "@/admin/components/shared/kit";
import { LabelWithHelp } from "@/admin/components/shared/help-tooltip";
import { FALLBACK_TIMEZONE, getLocale, resetTimezoneCache } from "@/admin/lib/datetime";
import { timezoneOptions } from "@/admin/lib/timezones";
import { getConfig } from "@/admin/lib/config";
import { interpolate, named } from "@/admin/lib/i18n";
import { useAutosave } from "@/admin/hooks/use-autosave";
import { SaveNote, SaveNoteScope } from "@/admin/lib/save-note";
import { assistantName } from "@/admin/components/assistant/shared";
import { apiFetch } from "@/admin/lib/api";
import { isEmail, isPhone, publicLinkProblem } from "@/admin/lib/validate";

/**
 * Assistente > Dati attività: the business's name and description, address,
 * hours, contacts and social links.
 *
 * Structured content used by the business_info tool, saved independently
 * from site ingestion and the agent's persona. The left card shows the facts
 * the way a visitor gets them in chat; every value is edited in place on the
 * right and saves by itself (owner pick 15): a switch or the time zone at once, a
 * text field when it is left or on Enter. A value the server would refuse is not
 * sent; the field says why.
 */

const WEEKDAY_KEYS = [
  { key: "mon", i18n: "conversions.monday", fallback: "Monday" },
  { key: "tue", i18n: "conversions.tuesday", fallback: "Tuesday" },
  { key: "wed", i18n: "conversions.wednesday", fallback: "Wednesday" },
  { key: "thu", i18n: "conversions.thursday", fallback: "Thursday" },
  { key: "fri", i18n: "conversions.friday", fallback: "Friday" },
  { key: "sat", i18n: "conversions.saturday", fallback: "Saturday" },
  { key: "sun", i18n: "conversions.sunday", fallback: "Sunday" },
];

const WEEKDAY_KEYS_ORDER = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const SOCIAL_PLATFORMS = [
  { key: "facebook", label: "Facebook", placeholder: "https://facebook.com/..." },
  { key: "instagram", label: "Instagram", placeholder: "https://instagram.com/..." },
  { key: "twitter", label: "X / Twitter", placeholder: "https://x.com/..." },
  { key: "linkedin", label: "LinkedIn", placeholder: "https://linkedin.com/..." },
  { key: "youtube", label: "YouTube", placeholder: "https://youtube.com/..." },
  { key: "tiktok", label: "TikTok", placeholder: "https://tiktok.com/..." },
];

/* ─── Hours: free text ("9:00-13:00, 15:00-19:00") read as ranges ─── */

// One parser for the admin's week view and the widget header's "open now".
export { parseHours };

/** A quiet, decorative street map behind the business pin (no real tiles). */
/**
 * Where the chat's map goes: a quiet dotted field with a pin and the name, never drawn roads (two white stripes read
 * as an unfinished stub, visual sweep 2026-12-17). No third-party map service: the real map is the widget's own.
 */
function MapSketch({ label }: { label: string }) {
  return (
    <div className="as-map" aria-hidden="true">
      <span className="as-map-mark">
        <MapPin className="as-map-icon" />
        {label && <span className="as-map-pin">{label}</span>}
      </span>
    </div>
  );
}

/**
 * The tenant-settings patch for the form's values. Hours and social links go
 * as the whole object, every key present and "" for a cleared one: the
 * server replaces what it holds with it, so emptying a field clears it.
 */
export function businessPayload(values: {
  address: string;
  phone: string;
  email: string;
  mapUrl: string;
  timezone: string;
  hours: Record<string, string>;
  social: Record<string, string>;
}) {
  const whole = (keys: { key: string }[], map: Record<string, string>) =>
    keys.reduce((acc, { key }) => ({ ...acc, [key]: (map[key] || "").trim() }), {} as Record<string, string>);
  return {
    business_address: values.address.trim(),
    business_phone: values.phone.trim(),
    business_email: values.email.trim(),
    business_hours: whole(WEEKDAY_KEYS, values.hours),
    business_social_links: whole(SOCIAL_PLATFORMS, values.social),
    business_map_url: values.mapUrl.trim(),
    timezone: values.timezone,
  };
}

/** Input ids in page order, for focusing the first wrong one. */
const FIELD_ORDER = [...WEEKDAY_KEYS_ORDER.map((key) => `business-hours-${key}`), "business-phone", "business-email", "business-map", ...SOCIAL_PLATFORMS.map((p) => `business-social-${p.key}`)];

/**
 * The reasons the form cannot be saved, by input id: the same rules as
 * Impostazioni > Avanzate (lib/validate.ts). Empty fields always pass.
 */
export function businessFieldErrors(
  values: { phone: string; email: string; mapUrl: string; social: Record<string, string> },
  t: (key: string) => string
): Record<string, string> {
  const errors: Record<string, string> = {};
  const link = (value: string) => {
    if (!value.trim()) return null;
    const problem = publicLinkProblem(value);
    return problem === "private" ? t("validation.webhookPrivate") : problem ? t("validation.webhookFormat") : null;
  };
  if (values.phone.trim() && !isPhone(values.phone)) errors["business-phone"] = t("validation.phone");
  if (values.email.trim() && !isEmail(values.email)) errors["business-email"] = t("validation.email");
  const map = link(values.mapUrl);
  if (map) errors["business-map"] = map;
  for (const platform of SOCIAL_PLATFORMS) {
    const problem = link(values.social[platform.key] || "");
    if (problem) errors[`business-social-${platform.key}`] = problem;
  }
  return errors;
}

/** The longest business name the API keeps (tenant setting business_name). */
const BUSINESS_NAME_MAX = 80;

/** The page with its own "Salvato" in the head. */
export function BusinessInfoSection(props: { routed?: boolean } = {}) {
  return <SaveNoteScope><BusinessInfoForm {...props} /></SaveNoteScope>;
}

function BusinessInfoForm({ routed = false }: { routed?: boolean }) {
  const { t, settings, updateSettings } = useApp();
  const { saveTenantSettings, error } = useSettings();
  const formRef = useRef<HTMLFormElement>(null);

  // The business's name and description (owner's pick 3): business_profile, saved with
  // POST /business-profile, which also gives the API the name e-mails go out under. The
  // widget's header has a title of its own (Personalizzazione, "Titolo nell'intestazione").
  const storedProfile = (settings.business_profile || {}) as Record<string, unknown>;
  const [bizName, setBizName] = useState(String(storedProfile.name || ""));
  const [bizDesc, setBizDesc] = useState(String(storedProfile.description || ""));
  const identity = useMemo(() => ({ name: bizName.trim(), description: bizDesc.trim() }), [bizName, bizDesc]);
  const [savedIdentity, setSavedIdentity] = useState(() => JSON.stringify(identity));
  const [profileError, setProfileError] = useState<string | null>(null);

  const ts = (settings.tenant_settings || {}) as Record<string, any>;
  const [address, setAddress] = useState(ts.business_address || "");
  const [phone, setPhone] = useState(ts.business_phone || "");
  const [email, setEmail] = useState(ts.business_email || "");
  const [mapUrl, setMapUrl] = useState(ts.business_map_url || "");
  const [timezone, setTimezone] = useState<string>(
    ts.timezone || FALLBACK_TIMEZONE
  );
  // About 420 zones, each labelled with a new Intl formatter: built on every
  // keystroke in the form, it made typing lag.
  const zoneOptions = useMemo(() => timezoneOptions(timezone), [timezone]);

  // Live preview of the chosen zone, so picking one is self-evidently right.
  // "Lì adesso sono le 04:44 di giovedì": the time and the whole weekday apart ("le gio 04:44" read badly).
  const nowInTimezone = useMemo(() => {
    try {
      const now = new Date();
      const time = new Intl.DateTimeFormat(getLocale(), { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(now);
      const day = new Intl.DateTimeFormat(getLocale(), { timeZone: timezone, weekday: "long" }).format(now);
      return { time, day };
    } catch {
      return null;
    }
  }, [timezone]);

  const initHours = ts.business_hours || {};
  // Each day as open/closed and time slots; saved as the text the widget and the assistant read (week-hours.ts).
  const [week, setWeek] = useState<Record<string, DayHours>>(() =>
    WEEKDAY_KEYS.reduce((acc, d) => ({ ...acc, [d.key]: readDay(initHours[d.key] as string) }), {} as Record<string, DayHours>)
  );
  const hoursMap = useMemo(
    () => WEEKDAY_KEYS.reduce((acc, d) => ({ ...acc, [d.key]: writeDay(week[d.key]) }), {} as Record<string, string>),
    [week]
  );
  const updateDay = (key: string, day: DayHours) => setWeek((prev) => ({ ...prev, [key]: day }));
  // It replaces the whole week and saves at once: the toast puts the week of before back (and saves it).
  const copiedToast = useRef<string | number | null>(null);
  const copyMonday = () => {
    const before = week;
    setWeek(WEEKDAY_KEYS.reduce(
      (acc, d) => ({ ...acc, [d.key]: { ...before.mon, slots: before.mon.slots.map((slot) => ({ ...slot })) } }), {} as Record<string, DayHours>));
    copiedToast.current = toast(t("assistant.dati.copiedMonday"), {
      duration: 10_000,
      action: { label: t("assistant.faq.undo"), onClick: () => setWeek(before) },
    });
  };
  // Off this page the undo has nothing left to change: its toast goes too.
  useEffect(() => () => { if (copiedToast.current !== null) toast.dismiss(copiedToast.current); }, []);

  const initSocial = ts.business_social_links || {};
  const [socialMap, setSocialMap] = useState<Record<string, string>>(
    SOCIAL_PLATFORMS.reduce((acc, p: { key: string }) => ({ ...acc, [p.key]: (initSocial[p.key] as string) || "" }), {} as Record<string, string>)
  );
  const updateSocial = (key: string, val: string) => setSocialMap((prev) => ({ ...prev, [key]: val }));

  // What a save would send. Comparing it with the last saved one tells
  // whether there are changes the server does not have yet.
  const payload = useMemo(() => businessPayload({ address, phone, email, mapUrl, timezone, hours: hoursMap, social: socialMap }),
    [address, phone, email, hoursMap, socialMap, mapUrl, timezone]);
  const snapshot = JSON.stringify(payload);
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  const identityDirty = JSON.stringify(identity) !== savedIdentity;
  const dirty = snapshot !== savedSnapshot || identityDirty;

  // What cannot be saved, by input id. A field shows its reason once it was
  // left, or after a save was tried; the server refuses the same values.
  const fieldErrors = useMemo(() => {
    const errors = businessFieldErrors({ phone, email, mapUrl, social: socialMap }, t);
    // A day the editor flags (it shows the reason itself) blocks the save too.
    for (const d of WEEKDAY_KEYS) {
      const problem = dayProblem(week[d.key]);
      if (problem) errors[`business-hours-${d.key}`] = t(hoursProblemKey(problem));
    }
    return errors;
  }, [phone, email, mapUrl, socialMap, week, t]);
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const invalidCount = Object.keys(fieldErrors).length;
  const errorFor = (id: string) => (touched.has(id) ? fieldErrors[id] : undefined);
  const checked = (id: string) => {
    const message = errorFor(id);
    return {
      onBlur: () => setTouched((prev) => (prev.has(id) ? prev : new Set(prev).add(id))),
      "aria-invalid": message ? true : undefined,
      "aria-describedby": message ? `${id}-error` : undefined,
    } as const;
  };
  const fieldError = (id: string) => {
    const message = errorFor(id);
    return message ? <small id={`${id}-error`} className="ar-field-error">{message}</small> : null;
  };

  const autosave = useAutosave({
    ref: formRef,
    // The name and description (business_profile) save with the rest of the page.
    snapshot: `${snapshot}\n${JSON.stringify(identity)}`,
    dirty,
    // A value the server refuses is never sent: its field says why once it is left.
    blocked: invalidCount > 0,
    save: async () => {
      if (identityDirty) {
        // The whole stored profile goes back: the route replaces it (tone, policies ... stay).
        const profile = { ...(settings.business_profile || {}), ...identity };
        setProfileError(null);
        try {
          await apiFetch("/business-profile", { method: "POST", body: JSON.stringify(profile) });
        } catch (e) {
          setProfileError(t("assistant.dati.identityFailed"));
          throw e;
        }
        updateSettings({ business_profile: profile });
        setSavedIdentity(JSON.stringify(identity));
      }
      // Only the name or the description changed: the tenant settings are not sent again.
      if (snapshot === savedSnapshot) return;
      const sent = payload;
      if (!(await saveTenantSettings(sent))) throw new Error("not saved");
      setSavedSnapshot(JSON.stringify(sent));
      // Formatters memoise the zone; drop it so the dashboard re-renders in the
      // one that was just saved instead of waiting for a reload. Date formatters
      // read the boot config, while the editor reads React state: keep the
      // persisted timezone in both until the next page load.
      const config = getConfig();
      if (config?.settings?.tenant_settings) config.settings.tenant_settings.timezone = sent.timezone;
      resetTimezoneCache();
    },
  });
  // Something cannot be saved and the owner has left the fields: say so once, above the fields' own reasons.
  const touchedInvalid = Object.keys(fieldErrors).some((id) => touched.has(id) || id.startsWith("business-hours-"));
  const showFix = dirty && invalidCount > 0 && touchedInvalid && !autosave.typing;

  /* ─── What the visitor's card shows, from the draft ─── */
  const businessName = String(identity.name || getConfig()?.siteName || settings.tenant_domain || "").trim();
  const name = assistantName(settings, t("assistant.common.fallbackName"));
  const parsed = useMemo(() => {
    const out: Record<string, Range[]> = {};
    for (const d of WEEKDAY_KEYS) out[d.key] = parseHours(hoursMap[d.key] || "");
    return out;
  }, [hoursMap]);

  const openState = useMemo(() => {
    const now = nowIn(timezone);
    if (!now) return null;
    const todayText = (hoursMap[now.day] || "").trim();
    const today = parsed[now.day] || [];
    if (!todayText) return { tone: "mute" as const, label: t("assistant.dati.closedToday"), detail: "" };
    if (!today.length) return { tone: "mute" as const, label: t("assistant.dati.today"), detail: todayText };
    const current = today.find(([s, e]) => now.minutes >= s && now.minutes < e);
    if (current) return { tone: "accent" as const, label: t("assistant.dati.openNow"), detail: interpolate(t("assistant.dati.closesAt"), { time: hhmm(current[1]) }) };
    const next = today.find(([s]) => s > now.minutes);
    return {
      tone: "mute" as const,
      label: t("assistant.dati.closedNow"),
      detail: next ? interpolate(t("assistant.dati.opensAt"), { time: hhmm(next[0]) }) : "",
    };
  }, [timezone, hoursMap, parsed, t]);

  const focusField = (id: string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    el?.focus();
    el?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  };

  const directions = mapUrl.trim() || address.trim();

  return (
    // Enter in a field saves (hooks/use-autosave): the form itself never submits.
    <form id="as-business-form" ref={formRef} className="as-page" noValidate onSubmit={(event) => event.preventDefault()}>
      {routed && (
        <PageHead
          title={t("nav.leaves.assistente.dati")}
          help={`${interpolate(t("assistant.dati.subtitle"), { name, business: businessName || t("assistant.dati.theBusiness") })} ${t("assistant.dati.previewHint")}`}
          actions={<SaveNote />}
        />
      )}
      <fieldset className="as-dati min-w-0">
        {/* The business card as the visitor gets it in chat */}
        <aside className="as-card-preview" aria-label={t("assistant.dati.previewLabel")}>
          <MapSketch label={businessName} />
          <div className="flex flex-col gap-0.5">
            <span className="as-card-name px-1">{businessName || t("assistant.dati.theBusiness")}</span>
            <button type="button" className="as-card-line as-muted" onClick={() => focusField("business-address")}>
              {address.trim() || <span className="as-faint">{t("assistant.dati.addAddress")}</span>}
            </button>
          </div>
          {openState && (
            // One size and one baseline for the whole line ("Chiuso ora" was a step smaller than "apre alle 9:00").
            <button type="button" className="as-card-line as-card-status" data-testid="card-open-state" onClick={() => focusField("business-hours-mon")}>
              <Status tone={openState.tone}>{openState.label}</Status>
              {openState.detail && <span className="as-faint">· {openState.detail}</span>}
            </button>
          )}
          {(phone.trim() || email.trim()) && (
            <div className="flex flex-col">
              {phone.trim() && <button type="button" className="as-card-line as-small" onClick={() => focusField("business-phone")}>{phone.trim()}</button>}
              {email.trim() && <button type="button" className="as-card-line as-small" onClick={() => focusField("business-email")}>{email.trim()}</button>}
            </div>
          )}
          <div className="as-card-actions" aria-hidden="true">
            <span data-off={phone.trim() ? undefined : ""}><Phone />{t("assistant.dati.call")}</span>
            <span data-off={directions ? undefined : ""}><MapPin />{t("assistant.dati.directions")}</span>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col gap-7">
          {/* Who the business is: its name and what it does */}
          <section className="as-section" aria-labelledby="as-identity-title">
            <h2 id="as-identity-title" className="as-section-title">{t("assistant.dati.identityTitle")}</h2>
            <div className="as-grid2">
              <div className="as-field-card" style={{ gridColumn: "1 / -1" }}>
                <LabelWithHelp help={t("assistant.dati.nameHint")} label={t("labels.businessName")}>
                  <Label htmlFor="business-name" className="as-field-label">{t("labels.businessName")}</Label>
                </LabelWithHelp>
                <Input id="business-name" value={bizName} maxLength={BUSINESS_NAME_MAX} onChange={(e) => setBizName(e.target.value)}
                  placeholder={t("onboarding.businessNamePlaceholder")} />
              </div>
              <div className="as-field-card" style={{ gridColumn: "1 / -1" }}>
                <LabelWithHelp help={t("assistant.dati.descriptionHint")} label={t("labels.description")}>
                  <Label htmlFor="business-description" className="as-field-label">{t("labels.description")}</Label>
                </LabelWithHelp>
                <Textarea id="business-description" value={bizDesc} rows={3} className="resize-none" onChange={(e) => setBizDesc(e.target.value)}
                  placeholder={t("onboarding.businessDescPlaceholder")} />
              </div>
            </div>
          </section>

          {/* Hours as a visual week, each day edited in place */}
          <section className="as-section" aria-labelledby="as-hours-title">
            <div className="as-section-head">
              <LabelWithHelp help={t("assistant.dati.hoursHint")} label={t("conversions.businessHours")}>
                <h2 id="as-hours-title" className="as-section-title">{t("conversions.businessHours")}</h2>
              </LabelWithHelp>
              <span className="as-spacer" />
              <Button type="button" variant="ghost" size="sm" onClick={copyMonday} disabled={!week.mon.open || !!dayProblem(week.mon)}>
                <Copy className="size-3.5" />
                {t("assistant.dati.copyMonday")}
              </Button>
            </div>
            <HoursEditor
              days={WEEKDAY_KEYS.map((day) => ({ key: day.key, label: t(day.i18n) || day.fallback }))}
              value={week}
              onChange={updateDay}
              t={t}
            />
            {/* Sits with the hours because it is what they are stated in, and
                it is also the clock the assistant resolves "domani" against. */}
            <div className="as-field-card mt-1">
              <LabelWithHelp help={named(t, "settings.timezoneHint", assistantName(settings, ""))} label={t("settings.timezone")}>
                <span id="as-tz-label" className="as-field-label">{t("settings.timezone")}</span>
              </LabelWithHelp>
              <InlineSelect
                ariaLabel={t("settings.timezone")}
                value={timezone}
                onChange={setTimezone}
                options={zoneOptions}
                searchLabel={t("settings.timezoneSearch")}
              />
              {nowInTimezone && (
                <p className="as-faint text-[length:var(--ar-fs-xs)]" data-testid="timezone-now">
                  {interpolate(t("settings.timezoneNow"), nowInTimezone)}
                </p>
              )}
            </div>
          </section>

          {/* Contacts and place */}
          <section className="as-section" aria-labelledby="as-contacts-title">
            <h2 id="as-contacts-title" className="as-section-title">{t("conversions.contactDetails") || "Contact Details"}</h2>
            <div className="as-grid2">
              <div className="as-field-card" style={{ gridColumn: "1 / -1" }}>
                <Label htmlFor="business-address" className="as-field-label flex items-center gap-1.5"><MapPin className="size-3.5" />{t("conversions.address") || "Address"}</Label>
                <Input
                  id="business-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={t("placeholders.businessAddress")}
                />
              </div>
              <div className="as-field-card">
                <Label htmlFor="business-phone" className="as-field-label flex items-center gap-1.5"><Phone className="size-3.5" />{t("conversions.phone") || "Phone"}</Label>
                <Input
                  id="business-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t("placeholders.businessPhone")}
                  {...checked("business-phone")}
                />
                {fieldError("business-phone")}
              </div>
              <div className="as-field-card">
                <Label htmlFor="business-email" className="as-field-label flex items-center gap-1.5"><Mail className="size-3.5" />{t("conversions.email") || "Email"}</Label>
                <Input
                  id="business-email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("placeholders.businessEmail")}
                  type="email"
                  {...checked("business-email")}
                />
                {fieldError("business-email")}
              </div>
              <div className="as-field-card" style={{ gridColumn: "1 / -1" }}>
                <Label htmlFor="business-map" className="as-field-label">{t("conversions.mapUrl") || "Google Maps URL"}</Label>
                <Input id="business-map" type="url" value={mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://maps.google.com/..." {...checked("business-map")} />
                {fieldError("business-map")}
              </div>
            </div>
          </section>

          {/* Social links */}
          <section className="as-section" aria-labelledby="as-social-title">
            <h2 id="as-social-title" className="as-section-title">{t("conversions.socialLinks") || "Social Links"}</h2>
            <div className="as-grid2">
              {SOCIAL_PLATFORMS.map((platform) => (
                <div key={platform.key} className="as-field-card">
                  <Label htmlFor={`business-social-${platform.key}`} className="as-field-label">{platform.label}</Label>
                  <Input
                    id={`business-social-${platform.key}`}
                    type="url"
                    value={socialMap[platform.key]}
                    onChange={(e) => updateSocial(platform.key, e.target.value)}
                    placeholder={platform.placeholder}
                    {...checked(`business-social-${platform.key}`)}
                  />
                  {fieldError(`business-social-${platform.key}`)}
                </div>
              ))}
            </div>
          </section>

          {/* No save bar: only what went wrong, with the way to try again. */}
          {showFix ? (
            <p role="alert" className="text-sm text-tone-red">{t("validation.fixFields")}</p>
          ) : (error || profileError) && autosave.failed ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-sm text-tone-red">{error || profileError}</p>
              <Button type="button" variant="secondary" size="sm" onClick={autosave.retry}>{t("common.retry")}</Button>
            </div>
          ) : null}
        </div>
      </fieldset>
    </form>
  );
}
