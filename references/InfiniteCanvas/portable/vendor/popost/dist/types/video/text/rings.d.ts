/**
 * What lies right around the letters' shapes. Two colours that enclose each other inside the lines' boxes can be
 * letters with an outline, or the outline seen as letters; a colour that fills the box around the letters can be a
 * plate, or a light page behind the line. Their shapes tell them apart where their colours cannot:
 * - an outline is a thin ring that hugs each glyph's own shape: wherever the fill's strokes end, the outline's colour
 *   lies within a few pixels, on every line, whatever the picture is. The outline's own strokes end on the fill on
 *   their inner side and on the picture on their outer side, so on the lines where the picture is another colour than
 *   the fill only about half their ends meet it. Over a page of the fill's colour (white letters with a dark outline
 *   on a white page) each colour encloses the other there, and the other lines decide (hugOf);
 * - a plate is a filled region that reaches past the letters on all four sides with a margin and ends in an edge of
 *   its own, within about a line height of them; a page or a wall behind the line goes on past that (plateAround).
 */
import { type Frame, type Lab, type Rect, type Seen } from './frame';
/**
 * Where `c` lies on the way from `from` to `to`: t is 0 at from and 1 at to (more past it), off how far it is from
 * that way, with hue and saturation at 0.4 as dEdge weighs them (video keeps colour at half the resolution).
 */
export declare const along: (from: Lab, to: Lab, c: Lab) => {
    t: number;
    off: number;
};
/**
 * On one line: of the places where a colour's strokes end (a stroke pixel whose neighbour is not of its colour), the
 * share where the partner colour lies within `reach` pixels on that side. Undefined with fewer than 20 ends.
 */
export declare const hugOn: (f: Frame, px: number[], lab: Lab, partner: Lab, reach: number) => number | undefined;
/**
 * How closely a partner colour hugs a candidate's strokes over the lines it was found on: the lower quartile of
 * hugOn, so that it holds on nearly every line (0 when fewer than two lines tell).
 */
export declare const hugOf: (frames: Frame[], boxes: Rect[], px: number[][], at: (Lab | undefined)[], partner: Lab) => number;
/**
 * On one line: the plate around letters whose strokes are `px`, if `lab` makes one (h: the line's height). On each of
 * the four sides, outwards from the letters' extent, rows (or columns, away from the corners) mostly of that colour
 * start within a third of a line height, and a row that mostly is not follows within PLATE_REACH line heights. The
 * plate's pixels in those rows, which give its colour without the blends at the letters' edges; undefined when a side
 * does not end so.
 */
export declare const plateAround: (f: Frame, px: number[], lab: Lab, h: number) => Seen[] | undefined;
