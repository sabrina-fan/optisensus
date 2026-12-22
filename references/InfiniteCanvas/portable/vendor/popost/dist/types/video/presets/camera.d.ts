/**
 * Keyframed camera moves of a picture or video base: a pure function from the frame to the scale and offset of the
 * picture. Shared by the page runtime, the build step (how large to extract footage) and the tests.
 */
import type { CameraMove, ResolvedCameraMove } from '../types';
export interface CameraState {
    /** Around the centre of the canvas. */
    scale: number;
    /** Offset of the picture as fractions of the canvas width and height, applied with the scale around the centre. */
    translate: [number, number];
}
export declare const STILL_CAMERA: CameraState;
/** A move with its defaults filled in and its frames made absolute (start: the segment's first frame). */
export declare const fullMove: (m: CameraMove, start: number) => ResolvedCameraMove;
/**
 * The camera of a list of moves (in time order, not overlapping) at absolute frame n: the move under way, else the
 * end of the last move that has finished, else the start of the first.
 */
export declare const movesAt: (moves: readonly ResolvedCameraMove[], n: number) => CameraState;
/** The largest scale any of the moves reaches (each is monotonic, so at one of its ends). */
export declare const movesPeak: (moves: readonly ResolvedCameraMove[]) => number;
/**
 * How far an edge of the picture would show at the start or end of a move, as a fraction of the canvas (0 = none).
 * A covering picture shows no edge while |offset| <= (scale - 1) / 2 on both axes; scale and offset change together
 * along one eased progress, so the worst point is at an end.
 */
export declare const edgeShown: (m: ResolvedCameraMove) => number;
