/**
 * Robust comparisons of gray thumbnails shared by the readers that explain a frame as a warped or blurred copy of
 * another: a plain and a trimmed mean difference (items that stay sharp and upright over a layer that blurs, turns or
 * scales are a minority of pixels the trimmed mean leaves out), a warp about the centre and a Gaussian blur.
 */
/** Share of pixels a model may leave unexplained: items stay sharp and upright over a layer that blurs or turns. */
export declare const KEEP = 0.8;
/** Mean |a - b| and the mean of its smallest KEEP share (from a histogram of whole levels: linear in the pixels). */
export declare const diffs: (a: ArrayLike<number>, b: ArrayLike<number>) => [number, number];
/** How much of a frame's difference to its end a model leaves: the better of the plain and the trimmed ratio. */
export declare const ratio: (model: [number, number], before: [number, number]) => number;
/** Separable Gaussian blur (sigma in pixels); outside the frame is black, or the nearest edge pixel. */
export declare const gaussBlur: (g: ArrayLike<number>, w: number, h: number, sigma: number, black: boolean) => Float32Array;
/** Smallest scale at which a copy of a w x h picture turned by deg degrees still covers the frame. */
export declare const coverScale: (deg: number, w: number, h: number) => number;
/** [plain, trimmed] |m - ref turned by deg, scaled about the centre, shifted by tx, ty pixels| at every second pixel;
 *  outside ref is black. */
export declare const warpDiffs: (ref: ArrayLike<number>, m: ArrayLike<number>, w: number, h: number, deg: number, scale: number, tx?: number, ty?: number) => [number, number];
