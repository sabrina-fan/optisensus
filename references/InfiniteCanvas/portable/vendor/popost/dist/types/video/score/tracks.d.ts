/**
 * compareTracks: the trajectories of the reference (measure/tracks.ts) against the other video's, one by one. A path
 * of the reference is paired with the other's path of the same sort that lies nearest in time (the reference's seconds
 * mapped as compareShots maps them); what is told of both is the path angle, the size, the duration and, for a
 * transition, the shape of its edge, and 'differs' names in words what is not alike. An addition to the scores: nothing
 * here changes them.
 */
import type { Measure, Trajectory } from '../types';
/** What differs: angles this many degrees apart, sizes or durations in a ratio beyond these, places this far apart (fractions of the canvas). */
export declare const ANGLE_APART = 15;
export declare const SIZE_RATIO = 1.5;
export declare const TIME_RATIO = 1.33;
export declare const PLACE_APART = 0.15;
export interface TrackSide {
    /** Seconds of that video. */
    from: number;
    to: number;
    what: Trajectory['what'];
    /** An object or an element: its way and its size (fractions of the canvas). */
    pathAngle?: number;
    start?: [number, number];
    end?: [number, number];
    size?: [number, number];
    seconds: number;
    /** A transition: its edge, with the angle of a straight edge or a wedge and the centre of a circle. */
    edge?: string;
    edgeAngle?: number;
    centre?: [number, number];
}
export interface TrackDifference {
    /** The reference's path (tracks.json) and its shot, from 1. */
    id: string;
    shot: number;
    reference: TrackSide;
    /** Absent when the other video has no path there. */
    other?: TrackSide;
    differs: string[];
}
/** What is not alike between the two sides, each as a sentence with both numbers (the reference's first). */
export declare const trackDifferences: (a: TrackSide, b: TrackSide) => string[];
/** map: seconds of the reference to seconds of the other video. */
export declare const compareTracks: (ref: Measure, other: Measure, map: (t: number) => number) => TrackDifference[];
