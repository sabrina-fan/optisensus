/**
 * The picture dimensions: rhythm (change curves), colour (background and palette per shot) and picture (signature
 * thumbnails at the same times, on gray levels and on gradients).
 */
import type { DimensionScore, Measure } from '../types';
export declare const rhythm: (ref: Measure, other: Measure) => DimensionScore;
export declare const paletteDistance: (a: Measure["shots"][number]["palette"], b: Measure["shots"][number]["palette"]) => number;
export declare const colour: (ref: Measure, other: Measure) => DimensionScore;
/** Similarity of two thumbnails: layout (correlation of levels) and edges (correlation of gradient magnitudes). */
export declare const thumbSimilarity: (a: Uint8Array, b: Uint8Array, w: number, h: number) => {
    px: number;
    grad: number;
};
export declare const picture: (ref: Measure, other: Measure) => DimensionScore;
