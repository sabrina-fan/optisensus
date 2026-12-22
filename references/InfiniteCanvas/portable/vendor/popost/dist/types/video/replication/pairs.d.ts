import type { Runtime } from '../../runtime';
import { probe } from '../media/ffmpeg';
import type { Problem } from '../types';
export declare const PAIRS_FILE = "replication.pairs.json";
export interface PairTrim {
    in: number;
    out: number;
    unit: 'frames' | 'seconds';
}
export interface PairSide {
    file: string;
    sha256: string;
    source: string;
    product?: string;
    character?: string;
    stage?: string;
    sourceFps: number;
    /** End is exclusive. Frame values always use this side's sourceFps, never the project clock. */
    trim: PairTrim;
}
export interface PairEvidence {
    kind: 'observed' | 'measured' | 'user' | 'unknown';
    source: string;
    sourcePairId: string;
    referenceSha256: string;
    remakeSha256: string;
    detail: string;
}
export interface VideoPair {
    id: string;
    sourcePairId?: string;
    relationship?: string;
    reference: PairSide;
    remake: PairSide;
    evidence?: PairEvidence[];
}
export interface PairManifest {
    version: 1;
    pairs: VideoPair[];
}
export interface PairUse {
    pairId: string;
    side: 'reference' | 'remake';
    file: string;
    sourceFps: number;
    trim: PairTrim;
}
export interface PairFileFacts {
    sha256: string;
    fps: number;
    frames: number;
}
export interface PairValidationOptions {
    uses?: readonly PairUse[];
    files?: Readonly<Record<string, PairFileFacts>>;
}
export interface PairAudit {
    status: 'verified' | 'pending' | 'invalid';
    problems: Problem[];
    pairs: VideoPair[];
}
/** Checks evidence and known file facts, never guesses a product, actor or relationship from a filename or hash. */
export declare const validatePairs: (value: unknown, o?: PairValidationOptions) => PairAudit;
export declare const readPairs: (rt: Runtime, dir: string, file?: string) => Promise<PairManifest>;
/** Local-only verification; no parsing, generation, account call or remote media request is made here. */
export declare const checkPairs: (rt: Runtime, dir: string, value: unknown, o?: {
    uses?: readonly PairUse[];
    probe?: typeof probe;
}) => Promise<PairAudit>;
