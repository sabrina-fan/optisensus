import { type Frame, type Lab, type Rect, type Rgb } from './frame';
/** ΔE within which a pixel is of a colour. */
export declare const NEAR = 16;
/** ΔE within which two clusters, or one cluster on two lines, are one colour. */
export declare const SAME = 14;
interface Cluster {
    lab: Lab;
    rgb: Rgb;
    share: number;
}
/** A colour that recurs from line to line: where it was found (its colour on each line, undefined elsewhere). */
export interface Group {
    lab: Lab;
    rgb: Rgb;
    at: (Lab | undefined)[];
    lines: number;
}
/** The main colours of some pixels: the peaks of a coarse Lab histogram, merged within SAME, with their shares. */
export declare const coloursOf: (f: Frame, idx: number[]) => Cluster[];
/** The colours of each line's box, matched from line to line, the most common over all lines first. */
export declare const groupsOf: (per: Cluster[][]) => Group[];
/**
 * The pixels of a box near a colour that lie on thin strokes: on runs of that colour at most `max` long, across or
 * down. Runs are followed past the box, so the picture above and below the letters, which goes on outside the box,
 * is not taken for strokes.
 */
export declare const strokesOf: (f: Frame, box: Rect, lab: Lab, max: number) => number[];
/** The longest run of one colour, across or down, that is still a stroke of a letter: about a third of the line's box. */
export declare const strokeMax: (box: Rect) => number;
export {};
