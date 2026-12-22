import type { Runtime } from '../runtime';
import type { GlobalInstall } from './perform';
import { type UpdatePaths } from './state';
export declare const NO_AUTO_ENV = "POPOST_NO_AUTO_UPDATE";
export declare const RETRY_SAME_VERSION_MS: number;
/** False for the commands an update never starts after. */
export declare const autoCommand: (command: string, args: readonly string[]) => boolean;
/** Why this installation is never updated automatically, whatever the version; null when it may be. */
export declare const autoBlocker: (rt: Runtime, paths: UpdatePaths, target: GlobalInstall) => Promise<string | null>;
/**
 * Starts the background update when it may. Returns `started`, or a short word for the rule that held it back (for
 * tests; nothing is printed either way).
 */
export declare const startAutoUpdate: (rt: Runtime, paths: UpdatePaths, target: GlobalInstall, command: string, args: readonly string[]) => Promise<string>;
