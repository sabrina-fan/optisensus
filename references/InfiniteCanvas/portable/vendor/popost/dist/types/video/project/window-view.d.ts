/**
 * What a window shows of its picture at a frame: where the whole picture lies on the canvas (after its fit, focus and,
 * for a base, its camera), and the part of it the window lets through: the item's box, the canvas for a base, or the
 * opening an overlay leaves over a base (render/openings.ts). Pure; check-window.ts, check-subject.ts and the window
 * sheet share it, so the outline drawn and the numbers said are one.
 */
import type { Box, Resolved } from '../types';
import { type Window } from '../timeline/clock';
type Rect = [number, number, number, number];
/** Where the whole picture (w x h pixels) of a window lies on the canvas at frame n, in CSS pixels. */
export declare const pictureRect: (r: Resolved, w: Window, n: number, size: {
    width: number;
    height: number;
}) => Rect;
export interface WindowView {
    frame: number;
    /** The part of the picture shown, fractions of its width and height; absent when nothing of it is. */
    kept?: Box;
    /** Where that part is on the canvas, fractions of the canvas. */
    place?: Box;
    /** Where the whole picture lies on the canvas, fractions of the canvas (it reaches past the canvas when cropped). */
    picture: Box;
}
/** What window w shows of its picture at frame n; opening: the opening of its overlay at that frame (fractions of the canvas). */
export declare const viewAt: (r: Resolved, w: Window, n: number, size: {
    width: number;
    height: number;
}, opening?: Box) => WindowView;
/** A box of the picture (fractions) where it lies on the canvas at a view (fractions of the canvas). */
export declare const onCanvas: (v: WindowView, b: Box) => Box;
export {};
