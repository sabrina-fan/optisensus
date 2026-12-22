/**
 * Checks of transitions: where one is allowed, its direction, its side and strength, its length against the segments
 * it touches, and two transitions that would need the same frames of one segment.
 */
import type { Problem, Segment, TransitionSpec } from '../types';
import { type CheckContext } from './check-common';
/** Frames of a segment that the transition into it ('into') or out of it ('out') covers. */
export declare const framesUsed: (tr: TransitionSpec | undefined, fps: number, role: "into" | "out") => number;
export declare const checkTransition: (ctx: CheckContext, s: Segment, k: number) => Problem[];
/** The transition into a segment and the one out of it must not need more frames of it than it has. */
export declare const checkTransitionOverlaps: (ctx: CheckContext) => Problem[];
