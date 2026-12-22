/** A small grey picture: w x h cells, row by row; NaN where a cell is left out. */
export interface Small {
    w: number;
    h: number;
    grey: Float32Array;
}
export declare const SMALL_WIDTH = 64;
export declare const CHANGE_LEVEL = 10;
/**
 * The small grey picture of an rgb24 frame of w x h, at most `width` cells wide; cells whose centre falls in `skip`
 * (from and to, fractions of the height) are left out, so that a band that changes on its own (a bar's mark) or stays
 * (a band laid over the picture) does not count.
 */
export declare const smallOf: (rgb: Uint8Array, w: number, h: number, o?: {
    width?: number;
    skip?: readonly [number, number];
}) => Small;
/** The share of the cells of two small pictures of one size that are off by `level` grey levels or more; a cell left out of either does not count. */
export declare const changedShare: (a: Small, b: Small, level?: number) => number;
