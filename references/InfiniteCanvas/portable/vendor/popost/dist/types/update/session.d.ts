import type { Runtime } from '../runtime';
import { type UpdatePaths } from './state';
export declare const NO_CHECK_ENV = "POPOST_NO_UPDATE_CHECK";
export declare const UPDATE_COMMAND = "popost update";
/** How long the end of a command waits for a registry request that is still open. */
export declare const GRACE_MS = 300;
export interface UpdateSession {
    /** The runtime the command runs with: the given one, plus the `update` field for its JSON output when there is news. */
    readonly rt: Runtime;
    /** After the command: lets the background request finish within the grace, then drops it. Never throws. */
    close(): Promise<void>;
}
/** The directory of the update state when this run takes part at all. */
export declare const activePaths: (rt: Runtime, command: string) => UpdatePaths | undefined;
/** `command`: what installs it: `popost update`, or the command of the package manager that keeps this copy. */
export declare const availableMessage: (latest: string, command?: string) => string;
export declare const updatedMessage: (version: string) => string;
export declare const autoFailedMessage: (version: string, reason: string) => string;
export declare const openUpdateSession: (rt: Runtime, command: string, args?: readonly string[]) => Promise<UpdateSession>;
