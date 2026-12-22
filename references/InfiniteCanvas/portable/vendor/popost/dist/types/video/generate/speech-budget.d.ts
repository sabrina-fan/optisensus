import { type Pace } from '../retarget/pace';
import type { Problem } from '../types';
import { type BeatTimes } from './dialogue';
/** Characters a second of ordinary speech to a camera, for languages whose pace differs from their script's default. */
export declare const LANGUAGE_PACE: Readonly<Record<string, number>>;
/** What a user who asked for a slow delivery gets: this share of the rate that would hold otherwise. */
export declare const SLOW = 0.75;
/** A clip may be ordered this much longer than its lines need: a whole second (models take whole seconds), or this share of the need when that is more. */
export declare const BUDGET_SLACK: {
    readonly seconds: 1;
    readonly share: 0.15;
};
/**
 * A clip of up to this many seconds is never refused for its length: which lengths a model makes is the generator's
 * business, and this is near the shortest one makes (SHORT_CLIP of the request list).
 */
export declare const SHORTEST_ORDER = 5;
/** What a project's clips of one speaker were heard to do (speech-pace.ts). wide: counted in Han, kana or hangul. */
export interface MeasuredPace {
    speaker: string;
    wide: boolean;
    charactersPerSecond: number;
    clips: number;
}
export interface SpeechRate {
    charactersPerSecond: number;
    from: 'asked' | 'measured' | 'reference' | 'default'; /** measured: in how many clips. */
    clips?: number;
}
/** The rate the lines of a clip are sized by. text: all its lines; speakers: who says them. */
export declare const speechRate: (o: {
    text: string;
    language?: string;
    speakers: readonly string[];
    pace?: unknown;
    measured?: readonly MeasuredPace[];
    reference?: Pace;
}) => SpeechRate;
export interface SpeechBudget {
    /** The whole seconds the lines need, and the most a clip of them may be ordered for. */
    needs: number;
    most: number;
    characters: number;
    rate: SpeechRate;
    /** Seconds to the end of the last line's slot, when the lines keep a template's beats or times written by hand. */
    slotsEnd?: number;
    /** Seconds from the clip's start to the end of the reference shot its last line begins in, in a video made from a template. */
    shotsEnd?: number;
}
/** What the lines of a request need; undefined for a request the budget does not look at (no native speech, or lines not yet in shape). */
export declare const speechBudget: (speech: unknown, o?: {
    times?: BeatTimes;
    measured?: readonly MeasuredPace[];
}) => SpeechBudget | undefined;
/** "about 6.8 characters a second (the pace of the reference's speaker)". */
export declare const rateSaid: (r: SpeechRate) => string;
/**
 * A speaking clip ordered for more seconds than its lines need. made: the file is there already (nothing more is paid
 * for it), so it is a warning to act on in the timeline, not a refusal.
 */
export declare const speechBudgetProblems: (r: {
    speech?: unknown;
    seconds?: unknown;
}, o: {
    at: string;
    times?: BeatTimes;
    measured?: readonly MeasuredPace[];
    made?: boolean;
}) => Problem[];
