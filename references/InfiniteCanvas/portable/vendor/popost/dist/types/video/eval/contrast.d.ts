/**
 * Whether a caption stands out from what is behind it. A text reader is no judge of that: on synthetic renders it read
 * white letters on a #f5f5f5 page (1.1:1) and black letters over a page full of black text, which a viewer barely
 * makes out. So the frame is measured as a viewer's eye takes it, against the colour the project gives the letters:
 * - What is behind the letters: an outline at least a pixel wide outside the glyphs (half of style.stroke) is; else
 *   the pixels of the frame in a ring around the line (ringOf), which are the plate when the caption has one, as it
 *   was drawn, and the picture when it has none. A shadow does not count: white letters with a soft dark shadow over
 *   a page of text were as hard to make out as without it (the reader missed three of four).
 * - A reading is a caption in one frame: the median WCAG contrast ratio of the letters to the ring, the share of the
 *   ring under LOW_CONTRAST, and how busy the ring is (changes between "about as light as the letters" and "not" per
 *   em along its rows). Three samples per caption and shot; the median of each counts.
 * - A caption does not stand out when its median ratio is under CALM, the share is PART or more, or the ring is BUSY
 *   or busier: one warning per shot, with the worst caption.
 * Thresholds, from 78 synthetic captions (1280x720, bold CJK at 4 to 6.5% of the height; plain white, black and
 * yellow, an outline, two plates, a shadow; over flat colours, pages full of text at 14, 20 and 28 px, a white window
 * with text over a dark desktop, a sky, colourful blocks), judged by eye on full-size crops:
 * - letters and background of about one colour came out at 1.0 to 2.1:1, yellow on mid grey or over the colourful
 *   blocks (weak but readable) at 2.84, white on mid grey (fine) at 4.06: CALM is 3, WCAG's ratio for large text;
 * - page text running behind or through a plain caption gave 0.78 to 5.95 changes per em, flat backgrounds and a
 *   caption on a dark band under a window full of text 0, the colourful blocks 0.19 to 0.23: BUSY is 0.6;
 * - plain white or black over the colourful blocks (readable) left 25 to 28% of the ring under 3:1; a caption half
 *   over a light area and half over a dark one leaves about half, which the median alone may pass: PART is 0.4.
 * The reader read 19 of the 41 captions warned about. One warning is too strict: white letters with a soft shadow
 *   over a light sky (1.79:1) read well.
 */
import type { Runtime } from '../../runtime';
import type { Problem, Resolved, ResolvedItem } from '../types';
/** A pixel this close to the letters' colour (WCAG ratio) does not set them apart. */
export declare const LOW_CONTRAST = 3;
/** Under this median ratio to what is behind them, the letters are drawn too close to its colour. */
export declare const CALM = 3;
/** From this share of what is around them under LOW_CONTRAST, the letters sit in part on something like themselves. */
export declare const PART = 0.4;
/** From this many changes per em around the line, text or fine detail of the picture runs behind it. */
export declare const BUSY = 0.6;
type Rgb = [number, number, number];
export interface Rgba {
    rgb: Rgb;
    alpha: number;
}
/** A colour the project schema accepts (hex, rgb(), rgba(), hsl(), hsla(), a few names); undefined for anything else. */
export declare const parseColour: (text: string) => Rgba | undefined;
/** WCAG relative luminance of an sRGB colour, 0 (black) to 1 (white). */
export declare const luminance: (c: readonly number[]) => number;
/** The WCAG contrast ratio of two luminances, 1 (the same) to 21 (black on white). */
export declare const ratioOf: (a: number, b: number) => number;
export interface Rect {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
/** Where the glyphs of a text item are, in pixels of the canvas: its lines set in its box, centred across it, aligned along it. */
export declare const textExtent: (item: ResolvedItem, canvas: {
    width: number;
    height: number;
}) => Rect | undefined;
export type Behind = 'outline' | 'shadow' | 'plate' | 'picture';
/** How a caption is drawn apart from the picture: an outline wide enough to see, a plate, a tight shadow (measured as the picture), or none. */
export declare const behindOf: (item: ResolvedItem, canvas: {
    height: number;
}) => {
    behind: Behind;
    colour?: Rgba;
    pad: number;
};
/**
 * The ring around a line where what is behind its letters is read: from just past its glyphs to half an em above and
 * below and an em to each side (where a line of the picture's own text that runs through the caption shows), or the
 * inside of its plate when it has one.
 */
export declare const ringOf: (extent: Rect, em: number, pad: number) => {
    inner: Rect;
    outer: Rect;
};
export interface ContrastReading {
    /** Median WCAG ratio of the letters to the ring, and the share of the ring under LOW_CONTRAST. */
    ratio: number;
    low: number;
    /** Changes between "about as light as the letters" and "not", per em along the rows of the ring: text or fine detail behind the line. */
    busy: number;
}
/**
 * The contrast of a caption over a frame (rgb rows from top, width w; rectangles in the frame's pixels). Letters drawn
 * at an opacity under 1 are blended with each pixel. With an outline, the outline is what is behind.
 */
export declare const readContrast: (o: {
    rgb: Uint8Array;
    w: number;
    h: number;
    top: number;
    letters: Rgba;
    opacity: number;
    inner: Rect;
    outer: Rect;
    em: number;
    outline?: Rgba;
}) => ContrastReading | undefined;
/** One caption in one shot: what is behind its letters and how far they stand out, the median over its samples. */
export interface CaptionContrast {
    id: string;
    text: string;
    /** The shot (segments[i]) and the seconds of it the caption is up in. */
    at: string;
    seconds: [number, number];
    behind: Behind;
    /** Median WCAG ratio of the letters to what is behind them; share of that under LOW_CONTRAST. */
    ratio: number;
    low: number;
    /** Texture behind the line (ContrastReading.busy). */
    busy: number;
    samples: number;
}
interface Sample {
    item: ResolvedItem;
    segment: number;
    frame: number;
    seconds: [number, number];
}
/** The frames to look at: SAMPLES per caption and shot it stays a second or more in, past its entrance and before its exit. */
export declare const contrastSamples: (resolved: Resolved, most?: number) => Sample[];
/** Measures every caption of a render against what is behind it (contrastSamples), one ffmpeg pass over the band the captions sit in. */
export declare const measureContrast: (rt: Runtime, video: string, resolved: Resolved) => Promise<CaptionContrast[]>;
/** Whether a caption stands out from what is behind it (see the thresholds above). */
export declare const standsOut: (c: Pick<CaptionContrast, "ratio" | "low" | "busy">) => boolean;
/** One warning per shot with a caption that does not stand out from what is behind it; the lowest ratio first. */
export declare const contrastProblems: (resolved: Resolved, captions: readonly CaptionContrast[]) => Problem[];
/** Per shot with captions, for the command's summary: how many, how many do not stand out, the lowest ratio and the busiest ring. */
export declare const contrastByShot: (captions: readonly CaptionContrast[]) => {
    at: string;
    captions: number;
    weak: number;
    lowestRatio: number;
    busiest: number;
}[];
export {};
