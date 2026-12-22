/**
 * A transition between a picture and a flat colour that mixes the two (a dissolve, or a zoom whose flat side shows no
 * scale) can be undone: with the mix weight of each frame known, the flat colour is taken out and what remains is the
 * picture as the frame shows it. Its scale against the picture's clean end tells a zoom from a dissolve, which the
 * scaled-blend fit cannot when only one side scales and that side fades.
 */
import type { Thumbs } from './pixels';
/**
 * Per frame of a picture-to-flat (or flat-to-picture) span: the scale about the centre (1 to 1.6) that best explains
 * the unmixed picture against its clean end, and its trimmed difference over that of scale 1. Empty when neither end
 * or both ends are flat.
 */
export declare const flatSideScales: (t: Thumbs, start: number, end: number, frames: readonly number[]) => Array<{
    frame: number;
    scale: number;
    ratio: number;
}>;
/** A zoom: one frame clearly scaled (ratio under 0.7), or two scaled frames that agree less clearly (under 0.9). Mixes
 *  of a picture and a flat colour that do not scale keep scale 1 on every frame. */
export declare const isFlatSideZoom: (t: Thumbs, start: number, end: number, frames: readonly number[]) => boolean;
