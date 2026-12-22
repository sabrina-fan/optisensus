/**
 * compareShots: where two videos differ most, shot by shot, so that whoever looks knows where to look. For each shot
 * of the reference, the matching part of the other video is found and compared on what can be told per shot:
 * picture (the signature thumbnails at matching moments), colour (ground and palette), motion (how much of the picture
 * changes, the camera, the motion events) and, when both were read, text (how many lines, where, how large; never
 * the words, which a re-creation changes). worst names the shots that differ most, each with the dimension that makes
 * it so and its seconds in both videos. An addition to scoreMeasures: nothing here changes its scores.
 *
 * The matching part: the reference's cuts are paired with the other's by their share of the length, one to one and in
 * order, and the time between paired cuts is mapped in proportion. Videos whose lengths differ by a few percent pair
 * their cuts all the same; a cut one of them misses is passed over, and the shots on either side of it are found by
 * share of the length.
 */
import type { Measure } from '../types';
import type { TextTrack } from '../text/types';
import { type Pair } from './pair';
import { type Window } from './shot-transition';
export declare const SHOT_DIMENSIONS: readonly ["picture", "colour", "motion", "text", "transition"];
export type ShotDimension = (typeof SHOT_DIMENSIONS)[number];
export { momentsOf } from './shot-transition';
export interface ShotSpan {
    from: number;
    to: number;
}
export interface ShotDifference {
    /** The reference's shot, from 1. */
    shot: number;
    /** Seconds in the reference, and of the matching part of the other video. */
    reference: ShotSpan;
    other: ShotSpan;
    /** cuts: both edges of the shot are cuts paired with the other's; share: at least one edge was placed by share of the length. */
    paired: 'cuts' | 'share';
    /** 0..1, 1 the same; a dimension that cannot be told for this shot is left out. */
    scores: Partial<Record<ShotDimension, number>>;
    /** The mean of its scores, and the lowest of them. */
    score: number;
    by: ShotDimension;
    /** The moment to look at, in seconds of both videos: the least alike pair of pictures, or the middle of the shot. */
    at: {
        reference: number;
        other: number;
    };
    /**
     * The motion amount of the shot in both videos (measure/amount.ts) and the other's as a multiple of the reference's
     * (amountRatio); left out when a measurement has no curve or the shot holds no value clear of its changes.
     */
    motionAmount?: MotionAmounts;
    /** by transition only: the change into the shot, in seconds of both videos (a look command shows it frame by frame). */
    change?: {
        reference: ShotSpan;
        other: ShotSpan;
    };
}
export interface MotionAmounts {
    reference: number;
    other: number;
    ratio: number;
}
/**
 * The whole videos' motion amounts, and the shots (from 1) whose picture moves much less or much more than the
 * reference's: a ratio outside LESS_MOTION .. MORE_MOTION where one of the two clearly moves (CLEAR_MOTION).
 */
export interface MotionComparison extends MotionAmounts {
    less: number[];
    more: number[];
}
export interface ShotComparison {
    shots: ShotDifference[];
    worst: ShotDifference[];
    motion?: MotionComparison;
}
/** Under this amount a picture reads as still (an encoder alone moves a still picture by a few tenths of a level): both sides of a ratio are held to it, so that two still shots compare as 1. */
export declare const STILL_AMOUNT = 0.5;
/**
 * A shot is named when it moves less than half or more than twice as much as its reference shot. Set on the shots of
 * the first re-makes made of generated clips (66 shots of five videos): the shots that looked right for their
 * reference lay between 0.6 and 1.95, clips generated or slowed down to move gently for a lively reference shot
 * between 0.2 and 0.4, a still scene for a filmed shot under 0.2, and footage for a still card above 2.5. Nothing
 * lay between 0.4 and 0.6, so the lower bound is firm; the upper one is close to the largest shot that looked right.
 */
export declare const LESS_MOTION = 0.5;
export declare const MORE_MOTION = 2;
/** A ratio counts only when one of the two shots moves at least this much: between two nearly still shots it is noise. */
export declare const CLEAR_MOTION = 2;
export declare const amountRatio: (reference: number, other: number) => number;
/** The reference's cuts paired with the other's by share of the length; r and o index the boundaries. */
export declare const pairCutsByShare: (ref: Measure, other: Measure) => Pair[];
/** Seconds of the reference to seconds of the other, as compareShots maps them. */
export declare const shotTimeMap: (ref: Measure, other: Measure) => ((t: number) => number);
export interface CompareShotsOptions {
    /** The text read from each video (popost video text, or describe's text.json); text is compared only with both. */
    text?: {
        reference: TextTrack;
        other: TextTrack;
    };
    /** How many shots worst names: default a third of the shots, at least 3 and at most 5. */
    worst?: number;
    /** Where a render's project has the change into each reference shot (from 0), in seconds of the other video (score/project-windows.ts). */
    windows?: (Window | undefined)[];
}
export declare const compareShots: (ref: Measure, other: Measure, o?: CompareShotsOptions) => ShotComparison;
