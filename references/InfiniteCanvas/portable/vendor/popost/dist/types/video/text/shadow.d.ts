/**
 * A shadow under outlined caption letters, read where it can be seen: over a light picture. A dark shadow behind a
 * dark outline vanishes over dark footage, and most caption lines sit over dark footage, so a test that pools every
 * line (letters.ts, shadowBeyond) hears mostly noise. Here only the lines with a light picture around them count, and
 * the fill's colour is not needed (white letters over a white page have the page's colour):
 * - along every row and column of a line's box, the outline's cores are the steps much darker than the picture, and
 *   each has a soft tail on either side: the steps that keep growing lighter until the picture. A sharp outline's tails
 *   are short and alike on both sides; a shadow cast down or to the right lengthens the tails on that side of the
 *   cores at the letters' far edges. Longer tails on one side, in the mean and in the share of long ones, give the
 *   shadow's direction, and how much longer its offset and softness;
 * - a soft glow with no offset lengthens both sides alike and is not told from a thicker outline (the style drawn for
 *   an outline has a soft shadow of its own).
 * Without enough light lines the answer is undefined: not seen is not the same as absent.
 */
import { type Frame, type Lab, type Rect } from './frame';
/** What was read: offsets and softness as shares of the font size, as a TextStyle's shadow takes them; confidence from the light lines it was seen on (four or more: 1). */
export interface ShadowReading {
    x: number;
    y: number;
    blur: number;
    confidence: number;
    lines: number;
}
/** The soft tails on the two sides of the outline cores along one axis (before: up or left; after: down or right). */
export interface AxisTails {
    before: number[];
    after: number[];
    lines: number;
}
/** What the outline cores showed over light pictures: their tails across rows (x) and columns (y), and the boxes' median height. */
export interface ShadowSides {
    x: AxisTails;
    y: AxisTails;
    height: number;
    light: number;
}
/** The tails of the outline cores in the boxes of the lines with a light picture around them. */
export declare const shadowSides: (frames: Frame[], boxes: Rect[], around: Lab[][]) => ShadowSides;
/**
 * A shadow under outlined letters, from the lines' frames, boxes and the picture around each line (pictureAround):
 * its offset and softness as shares of the font size; undefined when none was seen or too few lines had a light
 * picture to tell.
 */
export declare const shadowOf: (frames: Frame[], boxes: Rect[], around: Lab[][]) => ShadowReading | undefined;
