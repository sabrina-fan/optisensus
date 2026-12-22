/**
 * The curve of the main moving element of the shots that move throughout (measure/move.ts), measured while a
 * reference is described so that the scene of such a shot is written from numbers: where the thing goes, how long it
 * takes, its overshoot, its bounces, its squash and stretch, and the closest easing, ready to paste.
 *
 * The cost is bounded: at most MOST_SHOTS shots (the ones that move most), at most MAX_SECONDS of each, decoded at
 * WIDTH pixels. A shot in which no single thing can be followed (the camera moves, several things move, footage) gets
 * a line that says so and how to measure one element by hand.
 */
import type { Runtime } from '../../runtime';
import type { Measure, ShotCurves } from '../types';
export declare const MOST_SHOTS = 6;
export declare const MAX_SECONDS = 4;
export declare const WIDTH = 320;
/** The shots (from 0) to measure: those that move throughout with a still camera, the liveliest first. */
export declare const curveShots: (m: Measure) => number[];
/** The curves of one shot's main moving thing from its decoded frames. */
export declare const curvesOfShot: (frames: {
    width: number;
    height: number;
    fps: number;
    frames: readonly Uint8Array[];
}, shot: number, startFrame: number) => ShotCurves;
/** The curves of the shots that move throughout; [] when none does. Never fails a describe: a shot that cannot be decoded is left out. */
export declare const shotCurves: (rt: Runtime, video: string, m: Measure) => Promise<ShotCurves[]>;
/** The lines of shots/NN.md under "Motion events" for a shot's curves. */
export declare const curveLines: (c: ShotCurves) => string[];
