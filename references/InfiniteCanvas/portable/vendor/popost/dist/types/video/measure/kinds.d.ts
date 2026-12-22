/**
 * What kind of transition a span holds. The models of fits.ts and a few measures of movement and sharpness are
 * computed for the in-between frames, then a fixed order of rules picks the kind. When nothing fits well the best
 * guess is returned with a low confidence; a dissolve is not the fallback.
 */
import type { Direction, TransitionKind, WipeDirection } from '../types';
import type { Thumbs } from './pixels';
import { median } from './pixels';
import type { Signals } from './signals';
import type { BlendFit, EdgeFit, RegionFit, VeilFit } from './fits';
export interface Classified {
    kind: TransitionKind;
    direction?: WipeDirection;
    mode?: 'push' | 'cover' | 'reveal';
    via?: 'black' | 'white';
    confidence: number;
    /** Where the new shot takes over, when the kind says (fade: after the flat frame; wipe: half the frame new). */
    takeover?: number;
    /** No model explained the span: the kind is the closest model's, at a low confidence. */
    guessed?: boolean;
    /**
     * What the kind's model leaves unexplained of the in-between frames, 0..1, relative to the change across the span
     * (fits.ts), or the share of frames no reading of the switch explains (switch.ts). Absent for a cut.
     */
    residual?: number;
    /** A moving edge only: how far apart the edge stands across its travel, as a share of the frame (edgeShape). */
    bend?: number;
}
export interface Features {
    inner: number[];
    veil: VeilFit;
    blend: BlendFit;
    edge?: EdgeFit;
    region?: RegionFit;
    /** Largest turn of an in-between frame against the nearer end, degrees. */
    rotation: number;
    /** Largest |ln scale| of an in-between frame against the nearer end. */
    zoom: number;
    /** Camera-like travel over the span from consecutive frames, as shares of the frame. */
    path: number;
    net: number;
    heading: Direction;
    /** Least detail across (x) and down (y) inside the span, relative to the two ends. */
    rx: number;
    ry: number;
    softBoth: boolean;
    backSwings: number;
    jumps: number;
    /** Some in-between frame is a mix of both pictures (blend weight between 0.15 and 0.85), not one picture moved. */
    mixed: boolean;
    /** Scaled-blend fit (zoom): residual relative to the plain blend, the largest scale it used, and its own residual. */
    zoomFit: {
        gain: number;
        scale: number;
        residual: number;
    };
    /** Summed |shift| across and down between consecutive frames, shares of the frame. */
    pathX: number;
    pathY: number;
    /** The straight edge's residual found to the pixel, and how far apart the edge stands across its travel (edgeShape). */
    edgeShape?: {
        refined: number;
        bend: number;
    };
}
export declare const features: (t: Thumbs, sg: Signals, start: number, end: number) => Features;
/** lo and hi: the neighbouring boundaries, so that reading a side does not run into the next transition. */
export declare const classifySpan: (t: Thumbs, sg: Signals, start: number, end: number, lo?: number, hi?: number) => Classified;
/** Middle of a span: the frame types.ts puts the boundary on for a transition of end - start - 1 frames. */
export declare const midFrame: (start: number, end: number) => number;
export { median };
