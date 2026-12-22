import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
export interface SittingFrame {
    clip: string;
    at?: number;
}
/** What a request says of its sitting. */
export interface SittingDeclaration {
    id?: string;
    shares?: string;
    picture?: string;
    frame?: SittingFrame;
    apart?: string;
}
/** A sitting as the list declares it: what its clips share, the picture that carries it, its files in list order. */
export interface Sitting {
    id: string;
    shares: string;
    picture?: string;
    frame?: SittingFrame;
    files: string[];
}
/** The fields of a request this module reads; anything may be malformed before checkRequests has run. */
interface Listed {
    file?: unknown;
    cast?: unknown;
    sitting?: unknown;
    firstFrame?: unknown;
    lastFrame?: unknown;
    continues?: unknown;
}
export declare const SITTINGS_FILE = "production/sittings.json";
/** "shares" goes into every prompt of the sitting: a sentence or two, not a script. */
export declare const SHARES_MAX = 400;
/** A request made from frames (it starts from a picture): it takes no reference pictures. */
export declare const madeFromFrames: (r: Listed) => boolean;
/** The sitting a request belongs to, by id; undefined for none, for "apart" and for a malformed declaration. */
export declare const sittingIdOf: (r: unknown) => string | undefined;
/** The files of the project a request's declaration names: its picture, or the clip its frame comes from. */
export declare const sittingPaths: (r: unknown) => string[];
/** The sittings of a list by id, read leniently: the first "shares" and picture or frame written for each, and its files. */
export declare const sittingsOf: (requests: unknown) => Map<string, Sitting>;
/**
 * The clip a sitting makes first: the clip its frame is taken from, else its first file in the list. undefined when the
 * frame comes from a clip outside the list (it is there already, nothing waits).
 */
export declare const leadOf: (s: Sitting) => string | undefined;
/** What is wrong with the sittings of a list: each declaration, then each sitting as a whole. */
export declare const sittingProblems: (requests: readonly unknown[], found: ReadonlySet<string>, clips: ReadonlySet<string>) => Problem[];
/**
 * The guard against silence: a role in two or more clips of the list, at least one of them still to make, and none of
 * them says a sitting or why there is none. The identity picture keeps only the face; the look and the place would
 * follow each prompt's words, which models do not hold to. Clips made from frames carry the look of their frame, and
 * pictures (a look picture of the role, made before its clips) are not counted. exists: the files of the list that are
 * there already.
 */
export declare const silenceProblems: (requests: readonly unknown[], exists: ReadonlySet<string>) => Problem[];
/**
 * The sentence that points a clip at its sitting's picture @image<n>. It takes what "shares" names, as the picture
 * shows it, and leaves pose, action, framing and words to the clip's own description: a reference picture otherwise
 * pulls every clip towards its own pose and framing. cast: the clip has identity pictures, which keep the faces.
 */
export declare const sittingSentence: (n: number, shares: string, cast: boolean, product?: boolean) => string;
/** Where the frame of a sitting is kept, beside the clip it is taken from: "assets/a1.mp4" -> "assets/a1.sitting-studio.png". */
export declare const sittingFrameFile: (s: Sitting & {
    frame: SittingFrame;
}) => string;
/**
 * Takes the frame of a sitting from its clip, at its "at" or the middle, as a picture beside the clip. Taken again on
 * every call: a clip made again, or another "at", never leaves a stale picture behind. Returns its path in the project.
 */
export declare const takeSittingFrame: (rt: Runtime, dir: string, s: Sitting & {
    frame: SittingFrame;
}) => Promise<string>;
/** The sittings of a project and the reasons recorded for clips filmed apart: production/sittings.json. */
export interface SittingsRecord {
    version: 1;
    sittings: Record<string, Omit<Sitting, 'id'>>;
    apart?: {
        files: string[];
        why: string;
    }[];
}
export declare const readSittings: (rt: Runtime, dir: string) => Promise<SittingsRecord>;
/**
 * Records the sittings a list declares (and its "apart" reasons) into the project's record: a sitting takes what this
 * list says of it, with the files it had before; a file declared into a sitting leaves any other. Nothing is written
 * for a list that declares nothing.
 */
export declare const recordSittings: (rt: Runtime, dir: string, requests: readonly unknown[]) => Promise<void>;
/** What a clip held after its sitting's first clip came in says, and what the agent looks at before the next run. */
export declare const heldNext: (held: readonly {
    file: string;
    waitsFor?: string;
    sitting?: string;
    look?: string;
}[]) => string;
export {};
