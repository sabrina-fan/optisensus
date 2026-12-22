/**
 * Trajectories: where something was on screen over time, sampled, in fractions of the canvas. Two things are followed,
 * both on the every-frame thumbnails and both against a picture that holds still:
 *
 * - The region of the new picture during a transition (reveal.ts), when the pictures on both sides hold still and each
 *   pixel shows one of them: followed as the object at the region's front when a shape leads it, else as the middle of
 *   the region's edge, with the edge's shape. The window runs from where the picture before stops holding still (back to
 *   the cut before it, a second at most) to where the picture after holds still: an effect is often longer than the
 *   span the boundary was measured on. A transition that moves or mixes its pictures (a push, a dissolve) gives none.
 * - An element that travels while it appears or disappears (a motion event): the pixels of the event's box that differ
 *   from the picture without the element. An element that fades or grows in place gives none.
 *
 * Deterministic and cheap: sums over thumbnails, no search.
 */
import type { Boundary, ShotMeasure, Trajectory, TrajectoryPath, TrajectorySample } from '../types';
import type { Thumbs } from './pixels';
export declare const MOST_SAMPLES = 24;
export declare const pathOf: (samples: readonly TrajectorySample[], w: number, h: number, fps: number) => TrajectoryPath;
/** Every trajectory of a video: the transitions that are not cuts, then the events, in order of time. */
export declare const measureTracks: (t: Thumbs, boundaries: readonly Boundary[], shots: readonly ShotMeasure[]) => Trajectory[];
