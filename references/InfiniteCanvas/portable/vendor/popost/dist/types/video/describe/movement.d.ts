/**
 * Whether a shot keeps moving or comes in and then stands (measure/amount.ts, activityIn), said where the scene of
 * the shot is written: a shot that moves throughout cannot be re-made by entrances that finish early and a hold, and
 * its frames have to be looked at before its scene is written.
 */
import { type Activity } from '../measure/amount';
import type { Measure } from '../types';
/** In a few words, for a line of timeline.md. */
export declare const movementBrief: (a: Activity) => string;
/** The line of shots/NN.md. n: the shot from 1; written: its frame strip exists. */
export declare const movementLine: (a: Activity, n: number, written: boolean) => string;
/** The activity of every shot (undefined where it could not be told). */
export declare const activities: (m: Measure) => (Activity | undefined)[];
/** The shots (from 1) that move throughout. */
export declare const movingShots: (acts: readonly (Activity | undefined)[]) => number[];
/** The line of REFERENCE.md that names the shots whose frame strips must be opened; undefined when none moves throughout. */
export declare const movementCardLine: (acts: readonly (Activity | undefined)[], written: boolean) => string | undefined;
