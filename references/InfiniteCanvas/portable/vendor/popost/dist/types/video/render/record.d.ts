import type { Runtime } from '../../runtime';
import { type RecordedUnit } from './seen';
import { type PictureUnit } from './units';
import { type RoundReview } from './rounds';
export { ROUNDS, roundNext, roundsOf, SIMILAR, type RoundReview, type StillWorst } from './rounds';
export interface RenderEntry {
    /** The video written (absolute), a hash of its bytes, the hash of the project's picture files, when (ISO). */
    out: string;
    video: string;
    picture: string;
    at: string;
    /** A render made with --draft while these speaking clips had no measured speech (sound/speech-gate.ts): never delivered. */
    draft?: string[];
    /** The render's frame rate, and its shots and transitions with their states (a shot's kind is left out), and its person windows. */
    fps?: number;
    units?: StoredUnit[];
    /** Windows that must say more of what they show (render/window-units.ts): the render is not delivered. */
    unplaced?: string[];
}
/** A unit as the record keeps it: kind only for a transition or a window. */
export type StoredUnit = Omit<RecordedUnit, 'kind'> & {
    kind?: 'transition' | 'window';
};
export interface WorstShot {
    shot: number;
    score: number;
    by: string;
    /** The seconds of the render its look command shows, and the command (compare prints both). */
    at?: number[];
    look?: string;
}
export interface CompareEntry {
    at: string;
    /** The worst shots a look showed since this compare, at a moment of their look commands. */
    seen?: number[];
    /** The render compared: the hash of its bytes as it was rendered, and the state of the project it shows. */
    video: string;
    picture: string;
    /** The file given to compare, the reference and a hash of it, the text files when given (all absolute). */
    file: string;
    reference: string;
    referenceHash: string;
    referenceText?: string;
    otherText?: string;
    worst: WorstShot[];
    /** The mean score of all shots: worst always names a few shots, and one above the mean is not a difference to chase. */
    mean?: number;
}
/**
 * The renders recorded for a project in a work directory (absolute; work.ts): oldest first, as written. A reader that
 * does not run where the renders ran (a problem report) looks in the work directories the renders may have used.
 */
export declare const recordedRenders: (rt: Runtime, work: string, projectDir: string) => Promise<RenderEntry[]>;
/**
 * A hash of the project's files that change the picture: video.json, the files it names, and every file under assets/,
 * scenes/ and lib/ (a scene loads pictures and scripts by its own paths), sound files left out. The frame cache, the
 * project's notes and renders written into it do not count.
 */
export declare const pictureHash: (rt: Runtime, projectDir: string) => Promise<string>;
/** What a render lacks before it can be delivered, as render, compare, look and readback print it. */
export interface Delivery {
    review: {
        unseen: Record<string, unknown>[];
        worstUnseen: {
            shot: number;
            look?: string;
        }[];
        compared?: boolean;
        unplaced?: string[];
    };
    /** Every shot, transition and person window seen, every worst shot of the last compare seen since it, compared when the project was, no draft, every person window with its subject. */
    deliverable: boolean;
    /** The sentences of next that say what is left (none when nothing is). */
    left: string[];
}
export interface RenderReview {
    /** Set when the render before this one, of the same project, showed another state and was never compared. */
    warning?: string;
    next: string;
    /** What the new render lacks before it can be delivered (nothing of a new picture was looked at yet). */
    delivery?: Delivery;
}
/**
 * Records a render of the project into out (as the user typed both) and says what comes next. draft: the speaking
 * clips without measured speech of a render made with --draft, kept with it so that no later step delivers it. units
 * and fps: its shots and transitions (render/units.ts), what a look at it covers.
 */
export declare const reviewRender: (rt: Runtime, projectDir: string, out: string, o?: {
    draft?: readonly string[];
    units?: readonly PictureUnit[];
    fps?: number;
    unplaced?: readonly string[];
}) => Promise<RenderReview>;
export interface CompareReview extends RoundReview {
    /** The render compared was a draft (RenderEntry.draft): these clips had no measured speech, so it is never delivered. */
    draft?: string[];
    /** What the render compared lacks before it can be delivered: its unseen units and the worst shots just named. */
    delivery?: Delivery;
}
/** The project directory a render was made from, when the file is a render the record knows. */
export declare const projectOf: (rt: Runtime, file: string) => Promise<string | undefined>;
/** The clips without measured speech of a file that is a draft render (--draft), by its bytes; undefined for any other file. */
export declare const draftOf: (rt: Runtime, file: string) => Promise<string[] | undefined>;
export interface CompareInput {
    /** The video compared and the reference, absolute; the text files when given. */
    file: string;
    reference: string;
    referenceText?: string;
    otherText?: string;
    /** With the seconds of the render each one's look command shows, and the command. */
    worst: readonly WorstShot[];
    /** The mean score of all shots of the compare. */
    mean: number;
}
/** Records a compare of a render and says which round it is; undefined when the file is no render in the record. */
export declare const reviewCompare: (rt: Runtime, c: CompareInput) => Promise<CompareReview | undefined>;
/**
 * Records a look at a file: when it is a recorded render, the states of the shots and transitions its pictures showed
 * (frames of the render) are seen from now on, and of the person windows it showed close up at all their moments
 * (close: frames drawn cut to a window's box). Says what the render still lacks; undefined for a file no render wrote.
 */
export declare const recordLook: (rt: Runtime, file: string, frames: readonly number[], close?: readonly number[]) => Promise<Delivery | undefined>;
/** What a recorded render lacks before it can be delivered (readback); undefined for a file no render wrote. */
export declare const deliveryFor: (rt: Runtime, file: string) => Promise<Delivery | undefined>;
/** The unseen shots and transitions of a recorded render with its frame rate (look --unseen); undefined for a file no render wrote. */
export declare const unseenOf: (rt: Runtime, file: string) => Promise<{
    units: RecordedUnit[];
    fps: number;
} | undefined>;
