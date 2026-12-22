import { type LengthAsked } from '../project/length-asked';
import type { Problem } from '../types';
import { type BeatTimes, type DialogueSpeech } from './dialogue';
export interface ClipPlace {
    file: string;
    /** Whole seconds ordered. */
    seconds: number;
    /** Its first shot (from 1), where it starts on the reference's clock and what the reference gives it, in seconds. */
    shot: number;
    start: number;
    given: number;
    /** seconds - given. */
    over: number;
    /** The beats of the clip that are mostly said after what the reference gives it: lines of the next clip's time. */
    late: number[];
}
interface Speaking {
    file: string;
    seconds: number;
    speech: DialogueSpeech;
    made: boolean;
}
/** The speaking clips of a list that name beats of the template, each with its place on the reference's clock, in the order of the reference. */
export declare const clipPlaces: (clips: readonly Speaking[], times: BeatTimes) => ClipPlace[];
export interface ReferenceBudget {
    places: ClipPlace[];
    ordered: number;
    reference: number;
    problems: Problem[];
}
/**
 * The list's speaking clips against the reference. times: the template's (clips with beats); referenceSeconds: the
 * reference's length, for a list without beats; asked: the length the user asked for; made: the files that exist.
 */
export declare const referenceBudget: (requests: readonly unknown[], o: {
    times?: BeatTimes;
    referenceSeconds?: number;
    asked?: LengthAsked;
    made?: ReadonlySet<string>;
}) => ReferenceBudget;
export {};
