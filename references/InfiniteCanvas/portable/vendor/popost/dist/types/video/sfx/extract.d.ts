import type { Runtime } from '../../runtime';
import { type Onset } from '../sound/measure';
export declare const EXTRACT_METHOD = "onset-contrast-v1";
export declare const REFERENCE_DIR = "assets/sfx/reference";
export declare const CANDIDATES_FILE = "candidates.json";
export declare const REFERENCE_NOTE = "Taken from the reference for the user's own re-make only: it stays on this machine and is never uploaded anywhere.";
/** An onset stands out when its first 0.15 s rises this far above the bed of the 1.5 s before it. */
export declare const MIN_CONTRAST_DB = 9;
export declare const cueOfKind: (words: string) => string | undefined;
export interface FindInput {
    pcm: Float32Array;
    rate: number;
    /** The reference's onsets (sound.json); found here when not given. */
    onsets?: readonly Onset[];
    /** Seconds when someone speaks (the transcript's words). */
    speech?: readonly (readonly [number, number])[];
    /** What a listener named, with its time. */
    effects?: readonly {
        at: number;
        what: string;
        kind: string;
    }[];
    /** The music's beats, in seconds, when it has a sure grid. */
    beats?: readonly number[];
    max?: number;
}
export interface FoundSound {
    at: number;
    start: number;
    end: number;
    contrastDb: number;
    levelDb: number;
    score: number;
    cue?: string;
    what?: string;
}
export interface Passed {
    at: number;
    why: 'faint' | 'speech' | 'beat' | 'inside' | 'overlap' | 'short';
}
/** The candidates of a sound, the best first by score, at most max (default 12), then in time order. */
export declare const findEffectSounds: (o: FindInput) => {
    found: FoundSound[];
    passed: Passed[];
};
/** The receipt beside a sound cut from the reference: the effect record's fields (music/provenance.ts) and how it was cut. */
export interface ReferenceSound extends FoundSound {
    version: 1;
    source: 'reference';
    id: string;
    audioSha256: string;
    file: string;
    reference: {
        sha256: string;
        seconds: number;
    };
    method: string;
    note: string;
}
/** Cuts the candidates out of the reference into dir (the project, absolute), each with its receipt, and the list of them. */
export declare const cutEffectSounds: (rt: Runtime, dir: string, reference: string, found: readonly FoundSound[], seconds: number) => Promise<ReferenceSound[]>;
/** The candidates extract wrote into a project (dir: absolute); [] when it has none. */
export declare const readCandidates: (rt: Runtime, dir: string) => Promise<ReferenceSound[]>;
/** Whether a file (absolute) is a sound cut from a reference, by its receipt. */
export declare const fromReference: (rt: Runtime, file: string) => Promise<boolean>;
