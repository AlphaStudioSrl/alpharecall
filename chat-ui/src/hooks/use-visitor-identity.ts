import { useState, useEffect, useCallback, useRef } from "react";
import { getGatedItem, removeGatedItem, setGatedItem, writeConsent } from "@/lib/consent-storage";
import { fetchWithProofOfWork } from "@/lib/pow-fetch";
import { touchWidgetIdentity } from "@/lib/storage-expiry";
import { siteStorageScope } from "@/lib/site-scope";

interface WpUser {
  wp_user_id: number;
  user_email: string;
  display_name: string;
  avatar_url?: string;
}

interface ConsentExtra {
  consentPurposes?: {
    chatProcessing: boolean;
    notifications?: boolean;
    marketing?: boolean;
  };
  policyVersion?: string;
  policyTextHash?: string;
}

interface UseVisitorIdentityArgs {
  restBase: string;
  nonce?: string;
  chatSig?: string;
  chatTs?: string;
  deviceId?: string | null;
  wpUser?: WpUser | null;
  requireVisitorInfo: boolean;
  /** null/undefined = legacy default (True); false = suppress WP-user auto-register */
  autoRegisterWpUsers?: boolean | null;
  /** Whether the tenant has configured a privacy_notice_url. When false, convenience
   *  items fall back to legacy unconditional access (zero-impact for existing tenants). */
  privacyNoticeConfigured?: boolean;
  /** The chat is (or was) on screen: open, or in a page slot. Only then is an anonymous session
   *  created ahead of the first message; a hover or an invite that loads the app costs nothing. */
  sessionWanted?: boolean;
  /**
   * The chat session (lib/chat-session): awaited before registering, asked
   * again with `force` after a 403. Without it the props above are used.
   */
  getSession?: (options?: { force?: boolean }) => Promise<{ chatSig: string; chatTs: string; nonce: string }>;
}

interface UseVisitorIdentityReturn {
  visitorToken: string | null;
  visitorName: string | null;
  isIdentified: boolean;
  isRegistering: boolean;
  registerVisitor: (name: string, email: string, notifyOptIn: boolean, wpUserId?: number, avatarUrl?: string, consent?: ConsentExtra) => Promise<string>;
  ensureVisitorToken: () => Promise<string | null>;
  /** The server no longer has this visitor (visitor_unknown): drop its token and stored name. */
  forgetVisitorToken: () => void;
  /**
   * forgetVisitorToken, then a new visitor the way the first one was made: a
   * logged-in WP user registered again (when the site turned that on), else an
   * anonymous session. Null when the site asks who is writing: the
   * visitor-info form makes the new one.
   */
  renewVisitorToken: () => Promise<string | null>;
}

const getStorageKey = () => `alpharecall_visitor_token:${siteStorageScope()}`;
const getNameKey = () => `alpharecall_visitor_name:${siteStorageScope()}`;

function readStoredToken(): string | null {
  try {
    // visitor_token is strictly necessary (user submitted pre-chat form explicitly)
    const raw = getGatedItem(getStorageKey(), { strictlyNecessary: true });
    if (!raw) return null;

    // Parse the current envelope and legacy { token, expiresAt } envelopes.
    // Backend ownership tokens are opaque and do not expire, so an arbitrary
    // client TTL only caused repeated consent prompts.
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && typeof parsed.token === "string") {
        return parsed.token;
      }
    } catch {
      // Not JSON -- treat as legacy plain-text token and migrate below
    }

    // Legacy plain-text token: migrate to envelope format
    const envelope = JSON.stringify({ token: raw });
    setGatedItem(getStorageKey(), envelope, { strictlyNecessary: true });
    return raw;
  } catch {
    return null;
  }
}

function writeStoredToken(token: string): void {
  const envelope = JSON.stringify({ token });
  if (setGatedItem(getStorageKey(), envelope, { strictlyNecessary: true })) touchWidgetIdentity();
}

/** Before the app starts: the visitor a case e-mail's link stands for (lib/case-link.ts). */
export const storeVisitorToken = writeStoredToken;
/** The visitor this browser already is, if any: sent with the link so the server can tell a new browser. */
export const storedVisitorToken = readStoredToken;

export function useVisitorIdentity({
  restBase,
  nonce,
  chatSig,
  chatTs,
  deviceId,
  wpUser,
  requireVisitorInfo,
  autoRegisterWpUsers,
  privacyNoticeConfigured,
  sessionWanted = false,
  getSession,
}: UseVisitorIdentityArgs): UseVisitorIdentityReturn {
  const [visitorToken, setVisitorToken] = useState<string | null>(() => {
    return readStoredToken();
  });
  const [visitorName, setVisitorName] = useState<string | null>(() => {
    // visitor_name is convenience (survives reload) — gated when privacyNotice configured
    return getGatedItem(getNameKey(), {
      strictlyNecessary: false,
      privacyNoticeConfigured: !!privacyNoticeConfigured,
    });
  });
  const [isRegistering, setIsRegistering] = useState(false);
  const didAutoRegister = useRef(false);
  const didRegisterAnonymous = useRef(false);
  const visitorTokenRef = useRef(visitorToken);
  const autoRegistrationRef = useRef<Promise<string | null> | null>(null);
  const anonymousRegistrationRef = useRef<Promise<string | null> | null>(null);

  useEffect(() => {
    visitorTokenRef.current = visitorToken;
  }, [visitorToken]);

  /** POST /visitor-register with the session's headers, once more with a new session after a 403. */
  const postRegister = useCallback(async (body: Record<string, unknown>): Promise<Response> => {
    const send = (session: { chatSig?: string; chatTs?: string; nonce?: string }) => {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      // A guest sends no X-WP-Nonce at all.
      if (session.nonce) headers["X-WP-Nonce"] = session.nonce;
      if (session.chatSig) headers["X-AlphaRecall-Signature"] = session.chatSig;
      if (session.chatTs) headers["X-AlphaRecall-Timestamp"] = session.chatTs;
      if (deviceId) headers["X-AlphaRecall-Device-Id"] = deviceId;
      return fetchWithProofOfWork(`${restBase}/visitor-register`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
    };
    if (!getSession) return send({ chatSig, chatTs, nonce });
    const response = await send(await getSession());
    if (response.status !== 403) return response;
    const renewed = await getSession({ force: true }).catch(() => null);
    return renewed ? send(renewed) : response;
  }, [restBase, nonce, chatSig, chatTs, deviceId, getSession]);

  const registerVisitor = useCallback(async (name: string, email: string, notifyOptIn: boolean, wpUserId?: number, avatarUrl?: string, consent?: ConsentExtra) => {
    setIsRegistering(true);
    try {
      const body: Record<string, unknown> = { email, display_name: name, notification_consent: notifyOptIn };
      if (wpUserId) body.wp_user_id = wpUserId;
      if (avatarUrl) body.avatar_url = avatarUrl;
      if (consent?.consentPurposes) {
        body.consent_purposes = {
          chat_processing: consent.consentPurposes.chatProcessing,
          ...(typeof consent.consentPurposes.notifications === "boolean"
            ? { notifications: consent.consentPurposes.notifications }
            : {}),
          ...(typeof consent.consentPurposes.marketing === "boolean"
            ? { marketing: consent.consentPurposes.marketing }
            : {}),
        };
      }
      if (consent?.policyVersion) body.policy_version = consent.policyVersion;
      if (consent?.policyTextHash) body.policy_text_hash = consent.policyTextHash;

      const res = await postRegister(body);
      if (!res.ok) throw new Error("Registration failed");
      const data = await res.json();
      const token = data.visitor_token || data.data?.visitor_token;
      const displayName = data.display_name || data.data?.display_name || name;
      if (!token) throw new Error("Registration response did not include a visitor token");

      // Only an explicit processing grant may open consent-gated storage.
      // Silent token restoration and WordPress identity registration must not
      // manufacture a new consent decision.
      if (consent?.consentPurposes?.chatProcessing === true) {
        writeConsent("granted");
      }
      writeStoredToken(token);
      setGatedItem(getNameKey(), displayName, {
        strictlyNecessary: false,
        privacyNoticeConfigured: !!privacyNoticeConfigured,
      });
      visitorTokenRef.current = token;
      setVisitorToken(token);
      setVisitorName(displayName);
      return token;
    } finally {
      setIsRegistering(false);
    }
  }, [postRegister, privacyNoticeConfigured]);

  const registerAnonymousVisitor = useCallback(async (): Promise<string | null> => {
    // Another tab of the site may have made the visitor since this one loaded
    // (the token is shared in localStorage): use it. A second registration
    // would overwrite it, and the other tab's conversation would belong to a
    // token this browser no longer has.
    const adopt = (token: string) => {
      visitorTokenRef.current = token;
      setVisitorToken(token);
      return token;
    };
    const stored = readStoredToken();
    if (stored) return adopt(stored);
    setIsRegistering(true);
    try {
      const res = await postRegister({ anonymous: true });
      if (!res.ok) throw new Error("Anonymous session registration failed");
      const data = await res.json();
      const token = data.visitor_token || data.data?.visitor_token;
      if (!token) throw new Error("Anonymous registration response did not include a visitor token");
      // Both tabs registered at once: the first token stored wins, this one goes unused.
      const storedMeanwhile = readStoredToken();
      if (storedMeanwhile) return adopt(storedMeanwhile);
      // The ownership token is strictly necessary. Do not grant consent or
      // persist convenience/marketing fields for an anonymous session.
      writeStoredToken(token);
      visitorTokenRef.current = token;
      setVisitorToken(token);
      return token;
    } finally {
      setIsRegistering(false);
    }
  }, [postRegister]);

  const ensureVisitorToken = useCallback(async (): Promise<string | null> => {
    if (visitorTokenRef.current) return visitorTokenRef.current;
    if (autoRegistrationRef.current) return autoRegistrationRef.current;
    if (!anonymousRegistrationRef.current) {
      const registration = registerAnonymousVisitor();
      anonymousRegistrationRef.current = registration;
      void registration.finally(() => {
        if (anonymousRegistrationRef.current === registration) {
          anonymousRegistrationRef.current = null;
        }
      }).catch(() => undefined);
    }
    return anonymousRegistrationRef.current;
  }, [registerAnonymousVisitor]);

  const forgetVisitorToken = useCallback(() => {
    removeGatedItem(getStorageKey());
    removeGatedItem(getNameKey());
    visitorTokenRef.current = null;
    setVisitorToken(null);
    setVisitorName(null);
    // The next session is prepared as the first one was (effects below).
    didRegisterAnonymous.current = false;
    didAutoRegister.current = false;
  }, []);

  const renewVisitorToken = useCallback(async (): Promise<string | null> => {
    forgetVisitorToken();
    if (autoRegisterWpUsers === true && wpUser) {
      didAutoRegister.current = true;
      return registerVisitor(wpUser.display_name, wpUser.user_email, false, wpUser.wp_user_id, wpUser.avatar_url);
    }
    if (requireVisitorInfo) return null;
    didRegisterAnonymous.current = true;
    return ensureVisitorToken();
  }, [autoRegisterWpUsers, ensureVisitorToken, forgetVisitorToken, registerVisitor, requireVisitorInfo, wpUser]);

  // Auto-register for WP users, only when the site owner turned it on
  // (tenant setting auto_register_wp_users): it sends the logged-in user's
  // name and e-mail before they write, so a missing flag means off.
  useEffect(() => {
    const enabled = autoRegisterWpUsers === true;
    if (enabled && wpUser && !visitorToken && !didAutoRegister.current) {
      didAutoRegister.current = true;
      const registration = registerVisitor(
        wpUser.display_name,
        wpUser.user_email,
        false,
        wpUser.wp_user_id,
        wpUser.avatar_url
      );
      autoRegistrationRef.current = registration;
      void registration.finally(() => {
        if (autoRegistrationRef.current === registration) {
          autoRegistrationRef.current = null;
        }
      }).catch(() => undefined);
    }
  }, [wpUser, visitorToken, registerVisitor, autoRegisterWpUsers]);

  // Even when the tenant does not ask for contact details, create an opaque
  // visitor session so transcript reads and thread continuation stay bound to
  // the browser that started the conversation. Only once the chat is on screen,
  // and when the browser is idle: the request (and its proof of work) must not
  // compete with the panel opening. A send before then registers on its own
  // (ensureVisitorToken is shared), so the first message never waits on this.
  useEffect(() => {
    if (
      !sessionWanted ||
      requireVisitorInfo ||
      (wpUser && autoRegisterWpUsers !== false) ||
      visitorToken ||
      didRegisterAnonymous.current
    ) {
      return undefined;
    }
    const run = () => {
      if (didRegisterAnonymous.current) return;
      didRegisterAnonymous.current = true;
      void ensureVisitorToken().catch(() => undefined);
    };
    const idle = typeof window.requestIdleCallback === "function";
    const handle = idle ? window.requestIdleCallback(run, { timeout: 2000 }) : window.setTimeout(run, 200);
    return () => {
      if (idle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [sessionWanted, requireVisitorInfo, wpUser, visitorToken, autoRegisterWpUsers, ensureVisitorToken]);

  const isIdentified = !requireVisitorInfo || !!visitorToken;

  return { visitorToken, visitorName, isIdentified, isRegistering, registerVisitor, ensureVisitorToken, forgetVisitorToken, renewVisitorToken };
}
