/**
 * Images in an answer's text.
 *
 * The model writes markdown, and `![alt](https://anywhere/x.png)` made the
 * visitor's browser ask a host the business never chose (a page of the site
 * that quotes one, or a visitor's own prompt): their IP and user agent went
 * there. An image is drawn only when it comes from the business's own site:
 * the page's origin, or the home and uploads addresses the plugin prints in
 * the widget config (`siteImageBases`; the dashboard's config carries the same
 * for Prova). Any other becomes a plain link.
 * Tool cards are not markdown and keep their images.
 */

function configuredBases(): string[] {
  if (typeof window === "undefined") return [];
  // The widget's config on a page of the site (and on the demo, where it names the site being tried);
  // the dashboard's config in the admin, where Prova shows the same answers.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const page = window as any;
  return [page.AlphaRecallChat?.config?.siteImageBases, page.AlphaRecallAdmin?.siteImageBases]
    .flatMap((bases) => (Array.isArray(bases) ? bases : []))
    .filter((base): base is string => typeof base === "string");
}

function parse(address: string, base: string): URL | null {
  try {
    return new URL(address, base);
  } catch {
    return null;
  }
}

/** The address as an absolute http(s) one, or null (data:, javascript:, blob:, nonsense). */
export function webAddress(address: unknown, page = typeof window !== "undefined" ? window.location.href : ""): string | null {
  if (typeof address !== "string" || !address.trim() || !page) return null;
  const url = parse(address.trim(), page);
  return url && (url.protocol === "https:" || url.protocol === "http:") ? url.href : null;
}

/**
 * True when the image is the business's own: same origin as the page, or under
 * one of the site's bases (the uploads may sit on another host, so a base
 * matches by origin and path, never by origin of a third party alone).
 */
export function ownSiteImage(
  address: unknown,
  bases: string[] = configuredBases(),
  page = typeof window !== "undefined" ? window.location.href : "",
): boolean {
  const href = webAddress(address, page);
  if (!href) return false;
  const url = new URL(href);
  const here = parse(page, page);
  if (here && url.origin === here.origin) return true;
  return bases.some((base) => {
    const root = parse(base, page);
    if (!root || (root.protocol !== "https:" && root.protocol !== "http:") || root.origin !== url.origin) return false;
    const path = root.pathname.endsWith("/") ? root.pathname : `${root.pathname}/`;
    return url.pathname.startsWith(path);
  });
}

type Node = {
  type: string;
  url?: string;
  alt?: string | null;
  title?: string | null;
  identifier?: string;
  value?: string;
  children?: Node[];
};

/**
 * Remark plugin: an image that is not the site's own becomes a link to it,
 * named by its alt text or else its address; one that is not a web address at
 * all (data:, javascript:) becomes its alt text only.
 */
export function ownSiteImagesOnly(isOwn: (address: string) => boolean = (address) => ownSiteImage(address)) {
  return () => (tree: Node) => {
    const definitions = new Map<string, string>();
    const collect = (node: Node) => {
      if (node.type === "definition" && node.identifier) definitions.set(node.identifier, node.url || "");
      node.children?.forEach(collect);
    };
    collect(tree);
    const visit = (node: Node) => {
      if (node.type === "image" || node.type === "imageReference") {
        const address = node.type === "image" ? node.url || "" : definitions.get(node.identifier || "") || "";
        if (node.type === "image" && isOwn(address)) return;
        const alt = (node.alt || "").trim();
        const href = webAddress(address);
        if (node.type === "imageReference" && isOwn(address)) {
          node.type = "image";
          node.url = address;
          delete node.identifier;
          return;
        }
        delete node.identifier;
        delete node.alt;
        if (!href) {
          node.type = "text";
          node.value = alt;
          delete node.url;
          delete node.title;
          return;
        }
        node.type = "link";
        node.url = href;
        node.title = null;
        node.children = [{ type: "text", value: alt || href }];
        return;
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}
