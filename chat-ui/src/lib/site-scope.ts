/**
 * The site the widget's browser storage belongs to (S092).
 *
 * A WordPress in a folder of its host ("example.com/blog") is a site, and an account, of its own
 * (app/site_address.py), yet it shares the browser's origin, and so its localStorage, with the
 * host's root install and any other folder. Every key the widget keeps names the site: the host
 * for a root install (the keys of before, so nobody loses a chat), the host and the folder for a
 * WordPress in a folder, which the plugin passes as `config.sitePath` ("/blog"). One site's
 * visitor token, conversation, consent and pointers are never read, sent or wiped by another.
 *
 * Scripts of two sites on one origin can still read each other's storage: the browser offers no
 * boundary inside an origin. This keeps each widget to its own keys.
 */

const SITE_PATH = /^(?:\/[a-z0-9._~!$&'()*+,;=:@%-]+){1,8}$/;

/** The folder of this site, lower case ("/blog"), or "" for a root install. */
export function sitePath(): string {
  if (typeof window === "undefined") return "";
  const raw = (window as any).AlphaRecallChat?.config?.sitePath;
  const path = typeof raw === "string" ? raw.trim().toLowerCase().replace(/\/+$/, "") : "";
  return path.length <= 200 && SITE_PATH.test(path) ? path : "";
}

/** What every storage key of the widget ends with: "example.com" or "example.com/blog". */
export function siteStorageScope(): string {
  if (typeof window === "undefined") return "server";
  return `${window.location.host}${sitePath()}`;
}

/** The anonymous device ID's key: the one of before on a root install, the site's own in a folder. */
export function deviceIdStorageKey(): string {
  const path = sitePath();
  return path ? `alpharecall_device_id:${siteStorageScope()}` : "alpharecall_device_id";
}
