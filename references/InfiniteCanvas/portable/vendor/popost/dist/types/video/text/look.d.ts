/**
 * What is behind a caption's letters: a filled plate (a box of one colour around the line, clearly not the picture
 * around it), an outline, a shadow, or nothing; the colour that fills the letters; and a second fill colour on a word
 * or two of some lines (a highlight). Measured on the frames the text reader looked at, one per caption line (up to
 * MAX_SAMPLES), around the box the reader gave the line:
 * - a plate is a thin ring around the line's box of nearly one colour (its spread at most half the spread of the
 *   picture just outside it) that differs from that picture by ΔE 15 or more, ends within a line height above and
 *   below, and does so on most samples. Its colour and opacity: over a moving picture a see-through plate changes
 *   with what is behind it, so the plate's colour is fitted against the picture around it, sample by sample; padding
 *   and corner radius are read from where it ends and how much its corners are cut;
 * - without a plate, letters.ts tells the fill from an outline, a shadow or the picture: the fill is the colour that
 *   another colour encloses on all four sides, not the darkest or the most frequent pixels;
 * - highlight.ts finds words of another fill colour, and which words they were.
 * Every part has a confidence, and a colour only when it is sure (SURE). The style a fill gives its captions follows
 * it (retarget): the reference's plate, outline or plain letters, and its highlight colour for the words a fill marks.
 */
import type { Runtime } from '../../runtime';
import { type Frame, type Rect, type Rgb } from './frame';
import type { CaptionLook, TextTrack } from './types';
export type { Frame, Rect } from './frame';
/** Lines measured at most: one frame each, the longest-lived first. */
export declare const MAX_SAMPLES = 20;
/** Fewer caption lines than this are not enough to tell a plate from the picture. */
export declare const MIN_SAMPLES = 3;
/** pairs: a pixel just inside the plate's edge and one just outside it, on the same line across the edge. */
interface PlateReading {
    plate: boolean;
    colour: Rgb;
    around: Rgb;
    letters?: Rgb;
    pad: number;
    cut: number;
    height: number;
    pairs: [Rgb, Rgb][];
}
/** One sample: is the line on a plate, and if so its colour, the picture around it, its letters, padding and corner cut. */
export declare const plateOf: (f: Frame, box: Rect) => PlateReading;
/**
 * The look of the captions from frames already taken out, one per caption line, with each line's box in pixels and
 * what the reader read on it (for the words a highlight covers).
 */
export declare const lookOf: (frames: Frame[], boxes: Rect[], texts?: string[]) => CaptionLook | undefined;
/** The frames of a video's caption lines (one each, cropped to the band they sit in) and each line's box in them, in pixels. */
export declare const captionFrames: (rt: Runtime, video: string, track: TextTrack) => Promise<{
    frames: Frame[];
    boxes: Rect[];
    texts: string[];
}>;
/**
 * The look of a video's captions, from the frames of its caption lines; undefined with fewer than MIN_SAMPLES lines.
 * The frames are taken at the video's own size, cropped to the band the lines sit in with room around it.
 */
export declare const measureCaptionLook: (rt: Runtime, video: string, track: TextTrack) => Promise<CaptionLook | undefined>;
