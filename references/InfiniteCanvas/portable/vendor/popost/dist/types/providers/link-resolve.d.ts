/**
 * Share links the CLI resolves on the user's own machine before a link is submitted to the platform.
 *
 * A share link carries no post id: it only redirects to the post. The platform follows such links from its servers, and
 * some sites refuse those requests while a request from the user's machine gets through, so the CLI follows the
 * redirects here first and submits the post link it ends at. Nothing is charged for this and nothing but the link
 * itself is requested: https only, only hosts of the same site, at most MAX_HOPS hops of HOP_TIMEOUT_MS each, no
 * cookies. A hop is a 3xx with a Location header, or an HTML page that stands for one (meta refresh,
 * `location.replace("…")`, a link in `<noscript>`; at most the first HTML_HOP_MAX_BYTES of it are read); every other
 * response body is discarded. When the walk fails for any reason the original link is submitted unchanged and the
 * platform resolves it (or says why it cannot).
 *
 * The table mirrors the platform's own rules for the same links; short links the platform hands to its data source
 * (Douyin, TikTok, Xiaohongshu, Instagram, Kuaishou, WeChat) are not resolved here.
 */
import type { Runtime } from '../runtime';
export declare const MAX_HOPS = 5;
export declare const HOP_TIMEOUT_MS = 10000;
export declare const HTML_HOP_MAX_BYTES: number;
/**
 * Where an HTML page sends its reader, or null: a meta refresh, then a `location.replace("…")` / `location = "…"` with
 * a string literal, then a link inside `<noscript>`. Nothing else is read as a redirect.
 */
export declare const htmlRedirectTarget: (html: string) => string | null;
/**
 * The post link a share link leads to, or null when `link` is not a share link resolved locally or the walk did not
 * reach a post (refused, failed, left the site, too many hops).
 */
export declare const resolveShareLink: (rt: Runtime, link: string) => Promise<string | null>;
