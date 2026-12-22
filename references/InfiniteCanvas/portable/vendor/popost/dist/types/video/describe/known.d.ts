/**
 * How each value of a reading is known: measured, inferred or unknown, with a confidence where the measurement has one
 * and a few words on what it rests on. One rule per kind of value, so that measure.json ("known", by the value's path)
 * and the files a model reads (a tag in square brackets at the end of a line) say the same thing. Pure.
 */
import type { Boundary, Measure, ShotMeasure, Status, Trajectory } from '../types';
/** When the picture changes: always measured. */
export declare const whenKnown: (b: Boundary) => Status;
/**
 * A change that a standard transition does not make: an object leads it, or its edge is neither straight nor a circle
 * about the middle of the frame (the two shapes of the engine's wipe).
 */
export declare const ownEffect: (t: Trajectory) => boolean;
/**
 * The kind of a change: measured when its model explains the frames; inferred (the nearest model, named) when it does
 * not, or when the path measured for the change (track) is an effect of its own, which no standard kind makes.
 */
export declare const kindKnown: (b: Boundary, track?: Trajectory) => Status;
export declare const cameraKnown: (s: ShotMeasure) => Status;
export declare const trackKnown: (t: Trajectory) => Status;
/** The shape of a transition's edge: unknown when no model parts the two pictures. */
export declare const edgeKnown: (t: Trajectory) => Status | undefined;
/** The path of a change that is not a cut and has no trajectory: unknown, and why. */
export declare const NO_PATH: Status;
export declare const amountKnown: (m: Measure, k: number) => Status;
/** Every labelled value of a measurement, by its path. */
export declare const knownOf: (m: Measure) => Record<string, Status>;
/** The tag at the end of a line: " [measured 0.76]", " [inferred 0.21: why]", " [unknown: why]". */
export declare const tag: (s: Status) => string;
/** The legend of the tags, for the card. */
export declare const LEGEND = "Every value says how it is known, in square brackets where it is given: [measured 0.76] was read off the frames by a program (with its confidence, 0 to 1, when it has one); [inferred: ...] is concluded from measured facts and may be wrong: the frames confirm or correct it; [unknown: ...] could not be read, with the reason. \"(unsure)\" marks an inferred value in timeline.md.";
