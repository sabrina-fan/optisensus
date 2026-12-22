/**
 * The offline page sandbox. Pages are model-written HTML, so rendering them must never reach the network or read files
 * outside the project: the project tree is served to the browser from `rt.fs` under a fixed origin through request
 * interception, and every other request is aborted (and recorded). Scripts are off as well, so nothing in a page can open a
 * socket the interception does not see (`scripts` is for the deck converter, whose page holds only its own bundle).
 * Both the real disk and a host's virtual disk render the same way.
 */
import type { Browser, BrowserContext, Page } from 'playwright-core';
import type { Runtime } from '../runtime';
/** Nothing resolves this name: pages see it only because every request to it is answered from the project. */
export declare const PROJECT_ORIGIN = "http://popost.local";
export interface OfflineSession {
    readonly context: BrowserContext;
    /** URLs the page asked for and the sandbox refused, in request order. */
    readonly blocked: string[];
}
export interface OfflineOptions {
    /** Device pixel ratio: 1 for deliverable PNGs. */
    readonly scale: number;
    /**
     * Run page JavaScript. Off for every page that shows project HTML. `popost deck` turns it on for a page that contains only
     * its own bundle; the network boundary below is the same either way.
     */
    readonly scripts?: boolean;
}
/** The bytes of the project file a URL path names, or `null` when it is missing or outside `root`. */
export declare const readProjectFile: (rt: Runtime, root: string, urlPath: string) => Promise<{
    data: Uint8Array;
    path: string;
} | null>;
/** A browser context that can only see `root`: see the module comment. */
export declare const openOfflineContext: (rt: Runtime, browser: Browser, root: string, options: OfflineOptions) => Promise<OfflineSession>;
/**
 * A browser for `fn`, closed afterwards, and at once when the host aborts the command (`rt.signal`): a render that is
 * stuck must not keep a Chrome alive after its turn has ended.
 */
export declare const withBrowser: <T>(rt: Runtime, fn: (browser: Browser) => Promise<T>) => Promise<T>;
/** The URL a project-relative path (forward slashes) has inside the sandbox. */
export declare const projectUrl: (relPath: string) => string;
/** Run `functionSource` (a function expression as text) in the page with one JSON argument, and return its result. */
export declare const callInPage: <T>(page: Page, functionSource: string, arg?: unknown) => Promise<T>;
/** Wait until the page's fonts are ready and its images are decoded. */
export declare const settlePage: (page: Page) => Promise<void>;
/** Open a project page at its canvas size and wait until its fonts and images are ready. */
export declare const loadPage: (page: Page, relPath: string, width: number, height: number) => Promise<void>;
/** True when some `<img>` has no decodable bitmap: a missing file, a blocked external URL or a corrupt image. */
export declare const hasBrokenImage: (page: Page) => Promise<boolean>;
