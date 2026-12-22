/**
 * Who shows frames of the cache right now. A preview server and every render page keep a small file in
 * <project>/.cache/video/.holds/ that lists the directories they show and is written again every HOLD_REFRESH_MS; a
 * file not written for HOLD_TTL_MS belongs to a run that was killed, and is removed. Another run never removes a
 * directory a live file lists (frames.ts), so a render that ends does not take the pictures from under an open Studio.
 */
import type { Runtime } from '../../runtime';
/** Inside the frame cache (.cache/video); not a key, so never taken for a directory of frames. */
export declare const HOLDS_DIR = ".holds";
export declare const HOLD_REFRESH_MS = 30000;
export declare const HOLD_TTL_MS = 120000;
/**
 * True when dir is the directory its path says: no part of the way from the project to it is a link. A file system
 * without realpath has no links.
 */
export declare const isPlainInside: (rt: Runtime, root: string, dir: string) => Promise<boolean>;
export type HoldKind = 'preview' | 'render';
export interface FootageHold {
    readonly id: string;
    /** The directories (keys) shown from now on, in place of the ones named before. None: the file goes. */
    keep(keys: readonly string[]): Promise<void>;
    /** Ends the hold. */
    release(): Promise<void>;
}
/** A hold of the project (root: absolute). Nothing is written until keep() names a directory. */
export declare const holdFootage: (rt: Runtime, root: string, kind: HoldKind) => FootageHold;
export interface LiveHolds {
    /** Every directory a live hold lists. */
    keys: Set<string>;
    kinds: HoldKind[];
    /** A hold file could not be read (it is being written): what it lists is not known, so nothing is removed now. */
    unknown: boolean;
}
/** The holds written within HOLD_TTL_MS, without the one named `own`; older files are removed. */
export declare const liveHolds: (rt: Runtime, root: string, now: number, own?: string) => Promise<LiveHolds>;
