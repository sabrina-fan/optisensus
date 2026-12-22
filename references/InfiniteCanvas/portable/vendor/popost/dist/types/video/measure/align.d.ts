/**
 * Global motion between two gray frames: the similarity (scale, rotation and shift about the centre) that carries
 * the first picture onto the second. Fitted by Gauss-Newton on an image pyramid with Huber weights, so an element
 * that moves on its own does not drag the fit; an optional coarse search finds large moves first.
 * Units: tx, ty in pixels of the given frames; angle in radians, clockwise on screen (y grows downwards).
 */
export interface Similarity {
    scale: number;
    angle: number;
    tx: number;
    ty: number;
}
export declare const IDENTITY: Similarity;
export interface Alignment extends Similarity {
    /** Mean |b(W(p)) - a(p)| over the pixels of a that land inside b, after alignment, in levels. */
    residual: number;
    /** Mean |b(p) - a(p)| over the same pixels: the difference that no motion explains. */
    before: number;
    /** Share of a's pixels that land inside b. */
    coverage: number;
    /** Mean absolute gradient of a, in levels per pixel: how much there is to track. */
    texture: number;
}
export interface AlignOptions {
    init?: Similarity;
    /** Try a grid of shifts and scales on the coarsest level first (for moves larger than a few pixels). */
    search?: boolean;
    rotation?: boolean;
}
/** Fits the global motion from frame a to frame b (both gray, w x h). */
export declare const align: (a: ArrayLike<number>, b: ArrayLike<number>, w: number, h: number, opts?: AlignOptions) => Alignment;
/** True when b is mostly a moved, scaled or turned copy of a: the change between them is movement, not new picture. */
export declare const motionExplains: (m: Alignment) => boolean;
