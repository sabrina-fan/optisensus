/**
 * Small pixel helpers shared by every measurement. Frames are thumbnails: Uint8Array rows of rgb24 or gray8 bytes.
 * Distances are in 8-bit levels (0..255) unless a name says otherwise.
 */
import type { Decoded } from '../media/decode';
/** Thumbnails of the frames of a video: rgb24 and the matching gray8, all of one size. */
export interface Thumbs {
    width: number;
    height: number;
    /** Rate of these frames (the source rate when every frame was decoded). */
    fps: number;
    rgb: readonly Uint8Array[];
    gray: readonly Uint8Array[];
}
/** BT.601 luma in integer arithmetic, so the same bytes always give the same gray. */
export declare const grayOf: (rgb: Uint8Array) => Uint8Array;
export declare const thumbsOf: (d: Decoded) => Thumbs;
export declare const clamp: (v: number, lo: number, hi: number) => number;
export declare const meanOf: (a: ArrayLike<number>) => number;
export declare const stdOf: (a: ArrayLike<number>) => number;
/** Mean absolute difference of two equally long arrays. */
export declare const meanAbs: (a: ArrayLike<number>, b: ArrayLike<number>) => number;
export declare const median: (xs: readonly number[]) => number;
/** Linear-interpolated quantile (q in 0..1) of a list; 0 for an empty list. */
export declare const quantile: (xs: readonly number[], q: number) => number;
/** Pearson correlation; 0 when either side does not vary. */
export declare const correlation: (a: readonly number[], b: readonly number[]) => number;
/**
 * Area-average of a w x h image with ch interleaved channels onto a gw x gh grid (each output value is the mean of
 * the input pixels whose centres fall in its cell). Works for any sizes, so it is used both to shrink a frame by 2
 * and to make 16 x 16 signatures.
 */
export declare const resample: (src: ArrayLike<number>, w: number, h: number, ch: number, gw: number, gh: number) => Float32Array;
/** Mean absolute horizontal and vertical gradient of a gray image: how much fine detail it has. */
export declare const detailOf: (g: ArrayLike<number>, w: number, h: number) => [number, number];
/** Largest per-channel standard deviation of an rgb image: 0 for a flat colour whatever its brightness. */
export declare const flatnessOf: (rgb: ArrayLike<number>) => number;
/** Mean colour of an rgb image. */
export declare const meanColour: (rgb: ArrayLike<number>) => [number, number, number];
export declare const toHex: (c: readonly number[]) => string;
export declare const round: (v: number, digits?: number) => number;
