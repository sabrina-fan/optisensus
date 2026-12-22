/**
 * Spans of boundaries: the last frame that is purely the old shot and the first that is purely the new one.
 * - activeSpan widens a hard cut over the frames around it that are not their shot's normal picture: changing much
 *   faster than the shot usually does (the travel of a spin, a shake), softer (a defocus into the cut) or flat (the
 *   colour a fade passes through).
 * - refineSpan tightens a rough span to the frames that are measurably mixed, against the noise of each shot.
 */
import type { Signals } from './signals';
export interface Span {
    start: number;
    end: number;
}
/** A frame is flat (a plain colour card or the black of a fade) below this per-channel standard deviation. */
export declare const FLAT = 6;
/**
 * Widens the cut at frame b ({b - 1, b}) within lo..hi (frames of the neighbouring boundaries). A cut inside a busy
 * stretch keeps its one frame: the shot is that busy everywhere.
 */
export declare const activeSpan: (s: Signals, b: number, lo: number, hi: number) => Span;
/**
 * Tightens a rough span (s0 purely old, e0 purely new) to the frames that differ measurably from both ends: a frame
 * still counts as old while its distance to frame s0 stays under max(0.6, 2.5 x the old shot's frame-to-frame noise)
 * + 1.5% of the change across the span. The same from the other side. Also returns where the new picture takes over
 * (the first frame closer to the new end than to the old one).
 */
export declare const refineSpan: (s: Signals, s0In: number, e0In: number, lo: number, hi: number) => Span & {
    takeover: number;
};
