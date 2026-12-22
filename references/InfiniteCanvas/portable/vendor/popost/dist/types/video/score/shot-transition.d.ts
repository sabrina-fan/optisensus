/**
 * The transition dimension of a shot (score/shots.ts): how the reference's change into the shot compares with the
 * other video's change in the matching place. Left out when the reference changes by a cut.
 *
 * The other video's measured boundary is not required: a change drawn inside a scene, or a soft one, is not always
 * measured as a boundary. The change itself is compared, as the curve of how much of the picture changes between
 * sampled frames (measure.rhythm) over the reference's span and over the other's, resampled to the same length. A cut
 * where the reference has a 12-frame whip is a spike against a plateau. When the other has a measured change of its
 * own there, its kind joins (does the picture move, or only blend), and its direction and mode where both have one.
 *
 * Where the other's change stands: from the project it was rendered from when there is one (windows), else by the
 * time map of compareShots, searched within a tolerance that scales with the shots beside the change.
 */
import type { Boundary, Measure } from '../types';
/** Share of the shorter shot beside a change that the share-of-the-length mapping may be off: it drifts by a part of a shot, not by frames. */
export declare const SEARCH_SHARE_OF_SHOT = 0.25;
/** Seconds a project's own timeline may be off the render (a scene that starts its effect early or late): about a quarter of a second, the length of a short whip. */
export declare const PROJECT_SEARCH_S = 0.25;
/** Rhythm samples of context on each side of a change: the curve must come back to the shot's own level to show a spike or a plateau. */
export declare const CONTEXT_SAMPLES = 1;
/** The fewest points a window is resampled to: the curve is about ten samples a second, so a quarter-second change has 3. */
export declare const MIN_POINTS = 4;
/** A change in a hundredth of the picture is "nothing moves" (as the motion dimension reads it): the floor of the curve ratio. */
export declare const NOTHING_MOVES = 0.01;
/** Weights of the three things compared: the curve's shape (always there), what the change is named (kind, direction), and how plain it is (residual). Shape counts most because it is read from every frame; the other two are labels and share the rest. */
export declare const WEIGHTS: {
    readonly shape: 0.5;
    readonly kind: 0.25;
    readonly plain: 0.25;
};
/**
 * How far a preset of the engine is from its own model: none, it is drawn by it. A reference change whose label leaves
 * much unexplained (types.ts Boundary.residual) is a custom effect, and a plain preset does not draw it.
 */
export declare const PRESET_RESIDUAL = 0;
/** How many pictures of a change a look command shows: enough to see an edge travel, few enough to read at once. */
export declare const LOOK_MOMENTS = 6;
export interface Span {
    from: number;
    to: number;
}
/** What a change is named: a measured boundary's or a project's transition's kind and parameters. */
export type Declared = Pick<Boundary, 'kind' | 'direction' | 'mode' | 'via' | 'residual'>;
/** A change's place in seconds, and what the project that draws it calls it when it names one. */
export interface Window extends Span {
    declared?: Declared;
}
export interface TransitionResult {
    score: number;
    /** Seconds of the change in the reference and in the other video (where it was found). */
    reference: Span;
    other: Span;
}
export interface ChangeWhere {
    /** Seconds in the other where the change into the shot stands (centre of the search) and how far to search. */
    span: Window;
    tolerance: number;
}
/** Undefined for a shot the reference enters by a cut (or the first shot). */
export declare const transitionOf: (ref: Measure, other: Measure, into: Boundary | undefined, locate: (reference: Span) => ChangeWhere) => TransitionResult | undefined;
/** Evenly spaced seconds from the start of a change to its end, both included. */
export declare const momentsOf: (s: Span, n?: number) => number[];
