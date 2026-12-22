/**
 * Unified PostBundle for the source platforms (the five creation platforms plus the link-only ones: YouTube, Threads, LinkedIn, Reddit, Bilibili, Lemon8, Kuaishou, WeChat, Weibo), `postbundle.v1` (port of `post_bundle.py`). Pure local, no network:
 * - a pending ticket only records the source URL and platform; nothing is fetched or parsed, and a bundle stays at
 *   `parseStatus=pending` until a real parser fills it in. It is never faked into `ready`;
 * - `validateBundle` checks the structure of a bundle the user supplies;
 * - `evaluateBuildable` decides whether it can be built: missing images, no authorization or a pending parse block it.
 */
import type { Runtime } from '../runtime';
export declare const SCHEMA = "postbundle.v1";
export declare const PLATFORMS: readonly ["tiktok", "xiaohongshu", "instagram", "douyin", "x", "youtube", "threads", "linkedin", "reddit", "bilibili", "lemon8", "kuaishou", "wechat", "weibo"];
export declare const PARSE_STATUSES: readonly ["pending", "ready", "auth_failed", "missing_resources", "error"];
export declare const RESOURCE_KINDS: readonly ["image", "video", "music"];
export type Bundle = Record<string, unknown>;
/** Interface definition of a future parse service: a placeholder, with no client and no call. */
export declare const serviceConfig: () => {
    schema: string;
    status: string;
    endpoint: null;
    authEnv: null;
    note: string;
};
export type Platform = (typeof PLATFORMS)[number];
/** The hosts of each platform's post links, short links included (the same list as popost.ai's link input). */
export declare const PLATFORM_HOSTS: Readonly<Record<Platform, readonly string[]>>;
/** Each platform's name in English and Chinese, for messages that list the platforms. */
export declare const PLATFORM_NAMES: Readonly<Record<Platform, {
    readonly en: string;
    readonly zh: string;
}>>;
/** "TikTok, Douyin, … or Weibo" / "TikTok、抖音……或微博": every platform's name in the current message language. */
export declare const platformNameList: (conjunction: "and" | "or") => string;
/** The platform a post link belongs to, or `null` for a link of none of them (or no web link at all). */
export declare const platformOfUrl: (url: string) => Platform | null;
/** A pending ticket for a URL the user gave. Never fetches anything. */
export declare const makePendingTicket: (rt: Runtime, url: string, platform: string) => Bundle;
/** `[ok, errors]`: structure and types only; whether the bundle can be built is `evaluateBuildable`'s question. */
export declare const validateBundle: (data: unknown) => [boolean, string[]];
/**
 * `{buildable, blockers}`. Anything but `parseStatus=ready` blocks, so does a required but missing authorization, and
 * every resource needs a usable place: an existing local file (relative to `baseDir`) or an explicit URL with a license.
 */
export declare const evaluateBuildable: (rt: Runtime, bundle: Bundle, baseDir?: string | null) => Promise<{
    buildable: boolean;
    blockers: string[];
}>;
