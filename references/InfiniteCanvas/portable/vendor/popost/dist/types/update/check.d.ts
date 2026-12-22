/**
 * Asking the npm registry which version is published. The daily check makes one request, `GET <registry>/popost/latest`,
 * and, the first time that names a newer version, a second one, `GET <registry>/popost/<running version>`, to see that
 * the running build is a published one. A request that fails is tried again after an hour, not by every command. Only
 * the `name` and `version` strings of the answer and whether it carries a `deprecated` text are read, and a version
 * must be plain semver; nothing else the registry says is used, and nothing it names is ever run. A deprecated version
 * is announced and never installed automatically: `npm deprecate` is how a bad release is stopped.
 *
 * These are the requests of the check. An update makes more, when it runs: npm's own (`npm view`, `npm pack`,
 * `npm install`, with npm's registry, proxy and sign-in settings) and one from this process for the registry's signing
 * keys, `GET <registry>/-/npm/v1/keys` (update/verify.ts).
 */
import type { Runtime } from '../runtime';
import { type CheckState, type UpdatePaths } from './state';
export declare const DEFAULT_REGISTRY = "https://registry.npmjs.org";
/** One request may take this long; a command never waits for it (update/session.ts). */
export declare const REQUEST_TIMEOUT_MS = 2500;
export declare const httpUrl: (value: string | undefined) => string | undefined;
/**
 * The registry npm is set to use: `npm_config_registry` in the environment, then the `registry=` line of `~/.npmrc`,
 * then the official one. A mirror people configure for npm so serves the check too, as it will serve the install.
 */
export declare const registryUrl: (rt: Runtime) => Promise<string>;
/** The request with its own time limit, joined to the caller's abort signal. */
export declare const registryGet: (rt: Runtime, url: string, signal?: AbortSignal, timeoutMs?: number) => Promise<Response>;
export interface Published {
    readonly version: string;
    /** The registry marks the version as deprecated (`npm deprecate`): it is never installed automatically. */
    readonly deprecated: boolean;
}
/** `deprecated` in a registry answer: any text but the empty one (`npm deprecate popost@x ""` takes the mark away). */
export declare const isDeprecated: (value: unknown) => boolean;
/** What the `latest` tag names. Throws when the registry cannot be reached or answers with anything else. */
export declare const fetchLatestRelease: (rt: Runtime, signal?: AbortSignal) => Promise<Published>;
/** The version the `latest` tag names. */
export declare const fetchLatest: (rt: Runtime, signal?: AbortSignal) => Promise<string>;
/** Whether the registry has `version`: false only on a clear "no such version" (404). Throws when it cannot tell. */
export declare const fetchPublished: (rt: Runtime, version: string, signal?: AbortSignal) => Promise<boolean>;
/** No request is due: the last answer is under a day old, or the last failed request under an hour. */
export declare const checkIsFresh: (rt: Runtime, state: CheckState | null) => boolean;
/** Whether the running version is a published one, from the cache (`undefined`: not asked yet for this version). */
export declare const runningPublished: (state: CheckState | null) => boolean | undefined;
/**
 * One check: asks the registry and stores the answer. Never throws; a failure only records that a request was tried.
 * Returns the stored state, or null when nothing could be learnt.
 */
export declare const refreshCheck: (rt: Runtime, paths: UpdatePaths, signal?: AbortSignal) => Promise<CheckState | null>;
