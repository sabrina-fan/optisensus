/**
 * The real evaluation set lives outside the repository (POPOST_VIDEO_DATA). Two files describe it:
 *   cases.json  [{ id, type, video (path relative to the data directory), materials, brief }]
 *   split.json  { dev: [ids], heldout: [ids] }
 * Nothing of it is ever committed, and file names of its videos never go into the ledger.
 */
import type { Runtime } from '../../runtime';
/** The evaluation set cannot be read. The message says what to set. */
export declare class EvalSetError extends Error {
    name: string;
}
export interface EvalCase {
    id: string;
    type: string;
    video: string;
    materials: string[];
    brief: string;
}
export type EvalSet = 'dev' | 'heldout';
/** The cases of one set, with absolute video paths. */
export declare const loadSet: (rt: Runtime, dataDir: string, set: EvalSet) => Promise<EvalCase[]>;
