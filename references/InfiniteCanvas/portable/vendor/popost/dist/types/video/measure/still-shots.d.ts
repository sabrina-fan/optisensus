/**
 * A re-make that stands still where its reference keeps moving. For every shot of the reference that moves throughout
 * (amount.ts, activityIn), the matching part of the other video is looked at the same way: when it is still for more
 * than STILL_TOO_LONG of the shot, that is a problem with a name and a fix, not a number to note. It is the commonest
 * way a re-made motion graphic goes wrong: every element enters in the first third of a second and the shot is a
 * still picture from then on.
 */
import type { Measure } from '../types';
/** The share of a shot the re-make may be still when its reference shot moves throughout. */
export declare const STILL_TOO_LONG = 0.4;
export interface StillProblem {
    /** The reference's shot, from 1. */
    shot: number;
    name: 'still-while-reference-moves';
    /** The share of frame pairs that move, in both. */
    reference: {
        moving: number;
    };
    other: {
        moving: number;
        still: number;
        stillFrom?: number;
    };
    message: string;
    fix: string;
}
interface Span {
    from: number;
    to: number;
}
/**
 * The shots of `ref` that move throughout whose part of `other` is still for more than STILL_TOO_LONG. shots: each
 * reference shot (from 1) with its seconds in both videos, as compareShots gives them.
 */
export declare const stillProblems: (ref: Measure, other: Measure, shots: readonly {
    shot: number;
    reference: Span;
    other: Span;
}[]) => StillProblem[];
export {};
