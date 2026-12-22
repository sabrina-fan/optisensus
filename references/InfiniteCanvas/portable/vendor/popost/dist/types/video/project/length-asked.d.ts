/**
 * The length a video made from a reference is held to. A re-make is as long as its reference (the end card and the
 * platform's mark the template left out stay out), unless the user asked for another length: then their words and
 * the seconds are kept in the project (production/length-asked.json, written by --length-seconds with
 * --length-asked), and the checks of the clips ordered (generate/reference-budget.ts) and of the finished video
 * (check-length.ts) hold the video to that. Nothing else changes the length a video is held to: not a timing table,
 * not a note.
 */
import type { Runtime } from '../../runtime';
export declare const LENGTH_ASKED_FILE = "production/length-asked.json";
/** How far a video may run from the length it is held to, as a share of it. */
export declare const LENGTH_TOLERANCE = 0.1;
export interface LengthAsked {
    seconds: number;
    asked: string;
}
/** The length the user asked for, as the project keeps it; undefined when it keeps none. */
export declare const readLengthAsked: (rt: Runtime, dir: string) => Promise<LengthAsked | undefined>;
/** What --length-seconds and --length-asked give: both or neither, a positive length and the user's words. */
export declare const lengthAskedOf: (seconds: number | undefined, asked: string | undefined) => {
    length?: LengthAsked;
    error?: string;
};
export declare const recordLengthAsked: (rt: Runtime, dir: string, length: LengthAsked) => Promise<void>;
/**
 * The seconds of the reference a project was made from: the shots the template kept (reference.facts.json, on its
 * clock), else the measured file (reference.measure.json). Undefined for a project made from no reference.
 */
export declare const referenceSeconds: (rt: Runtime, dir: string) => Promise<number | undefined>;
