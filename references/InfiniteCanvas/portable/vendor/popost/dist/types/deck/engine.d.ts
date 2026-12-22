import type { Runtime } from '../runtime';
import type { DeckSession } from './types';
/**
 * A session over Chromium (`rt.launchBrowser`) for the project at `root`. The browser is closed when `fn` ends and at once
 * when the host aborts the command (`rt.signal`).
 */
export declare const chromeSession: (rt: Runtime, root: string) => DeckSession;
