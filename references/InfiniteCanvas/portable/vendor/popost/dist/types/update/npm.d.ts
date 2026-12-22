/** How the update mechanism starts npm: always a fixed argument list, never a shell, and never without a time limit. */
import type { Runtime, SelfInstall } from '../runtime';
/** A registry question (`npm view`, `npm root`) may take this long. */
export declare const NPM_QUERY_TIMEOUT_MS = 60000;
/** A download or an install may take this long; then npm is ended and the update counts as failed. */
export declare const NPM_INSTALL_TIMEOUT_MS: number;
/** How npm is started: its own script with the running Node, or the `npm` on PATH. */
export declare const npmCommand: (rt: Runtime, install: Pick<SelfInstall, "execPath">) => Promise<string[]>;
