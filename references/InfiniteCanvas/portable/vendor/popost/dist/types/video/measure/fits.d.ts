/**
 * Models of what happens inside a transition span, each fitted to the in-between frames with the span's two ends
 * A (last old frame) and B (first new frame) as the pictures being mixed. Residuals are relative to |A - B|, so 0 is
 * a perfect fit and 1 is as wrong as showing the other picture.
 */
import type { Direction, WipeDirection } from '../types';
/** A picture as interleaved rgb floats. */
export interface Img {
    w: number;
    h: number;
    data: Float32Array;
}
export interface VeilFit {
    /** Median relative residual of "frame = (1 - o) X + o C", X the old or the new picture, C the flat colour. */
    residual: number;
    via: 'black' | 'white';
    /** Veil opacity per in-between frame. */
    opacity: number[];
    /** Per in-between frame: true when the new picture is the one under the veil. */
    isNew: boolean[];
}
/** Fade or flash: each frame is the old or the new picture under a veil of black or white. */
export declare const fitVeil: (A: Float32Array, B: Float32Array, mids: readonly Float32Array[]) => VeilFit;
export interface BlendFit {
    residual: number;
    alpha: number[];
    rising: boolean;
}
/** Dissolve: every frame is A + alpha (B - A) with alpha rising through the span. */
export declare const fitBlend: (A: Float32Array, B: Float32Array, mids: readonly Float32Array[]) => BlendFit;
export type EdgeMode = 'wipe' | 'push' | 'cover' | 'reveal';
export interface EdgeFit {
    mode: EdgeMode;
    direction: Direction;
    residual: number;
    position: number[];
    /** Median error with the best blur along the travel axis over the error without: about 1 for a sharp slide, well
     *  under 1 when the pictures are smeared as they travel (a whip). */
    smear: number;
}
/**
 * Wipe or slide: a straight edge crosses the frame; on one side the old picture, on the other the new one, each
 * still (wipe) or moving with the edge (push: both, cover: the new one, reveal: the old one). The edge must travel
 * across the frame in order. Nothing moving is the simpler reading, so a moving mode must fit clearly better.
 */
export declare const fitEdge: (A: Img, B: Img, mids: readonly Img[]) => EdgeFit | undefined;
/**
 * How well a straight edge explains the frames once its place is found to the pixel (fitEdge searches a 24th of the
 * frame at a time): refined, the median residual then; bend, the median over the frames of how far apart the edge
 * stands in four bands across its travel when each band finds its own place (shares of the frame). A straight edge
 * stands in one place in every band; a curved one, or one led by a moving shape, does not.
 */
export declare const edgeShape: (A: Img, B: Img, mids: readonly Img[], fit: EdgeFit) => {
    refined: number;
    bend: number;
};
/** residual: how far each changing block is from the picture it is nearer to, relative to |A - B| (median over the frames both pictures share). */
export interface RegionFit {
    purity: number;
    direction?: WipeDirection;
    share: number[];
    residual: number;
}
/**
 * Shaped wipes (iris, clock, diagonal, blinds): block by block every in-between frame is the old picture or the new
 * one, the new part grows and a block, once new, stays new. The direction comes from the order in which blocks turn:
 * along x or y, or with the distance from the centre (center-out / edges-in). Blocks are the rgb block means of
 * the small picture (sw x sh blocks).
 */
export declare const fitRegion: (A: Float32Array, B: Float32Array, mids: readonly Float32Array[], sw: number, sh: number) => RegionFit | undefined;
/**
 * Zoom: every frame is a blend of the old picture scaled up and the new one scaled (a crossfade while the pictures
 * grow or shrink). gain: the scaled blend's residual over the plain blend's (well under 1 when scaling explains it).
 * residual: the scaled blend's mean residual relative to |A - B|, as the other models give theirs.
 */
export declare const fitScaledBlend: (A: Img, B: Img, mids: readonly Img[]) => {
    gain: number;
    scale: number;
    residual: number;
};
