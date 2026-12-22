import type { Box, Resolved } from '../types';
export interface PictureUnit {
    /** The segment's id; a transition has the id of the segment it leads into; a window, the id of its item or segment. */
    id: string;
    /** The shot's number from 1 (its place in the timeline); a transition has the number of the shot it leads into, a window that of the shot it starts in. */
    n: number;
    kind: 'shot' | 'transition' | 'window';
    /** Frames from .. to-1 of the render. */
    from: number;
    to: number;
    /** The state of its picture: 16 hex digits, the same for the same picture in any render of the project. */
    state?: string;
    /** A window: the frames a look must show (its start, middle, end and where it moves), and its box on the canvas at each. */
    at?: number[];
    boxes?: Box[];
}
/** The shots and transitions of a resolved timeline in timeline order; keys: the key of every frame, when the render kept them. */
export declare const unitsOf: (r: Pick<Resolved, "frames" | "segments">, keys?: readonly string[]) => PictureUnit[];
/**
 * The units that show at least one of these frames (whole frames of the render); a window, every one of its moments,
 * give or take a frame, among close: the frames drawn cut to a window's box (look --unseen), not a whole frame where
 * it is small.
 */
export declare const unitsShowing: <U extends Pick<PictureUnit, "from" | "to" | "at" | "kind">>(units: readonly U[], frames: readonly number[], close?: readonly number[]) => U[];
/** The state of the frames from .. to-1 of a render, when it kept the keys of its frames; salt sets a window's apart from a shot's. */
export declare const stateOf: (keys: readonly string[] | undefined, frames: number, from: number, to: number, salt?: string) => string | undefined;
/** A unit as a review names it: the shot (or the transition into it) by number and id, and its seconds in the render. */
export declare const unitEntry: (u: Omit<PictureUnit, "state">, fps: number) => Record<string, unknown>;
/** Three frames of a shot (a quarter, a half, three quarters in, as look's sheets of shots), or the first, middle and last of a transition; a window's moments. */
export declare const unitFrames: (u: Pick<PictureUnit, "kind" | "from" | "to" | "at">) => number[];
