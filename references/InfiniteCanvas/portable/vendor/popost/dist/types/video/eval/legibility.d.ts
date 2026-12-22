/**
 * How large the text of a render is, shot by shot. The text reader's boxes give every line it read; the size of a
 * line is estimated from its width (a full-width character is about one em wide, any other character about 0.48 em),
 * because the height of a reader's box has a floor of its own: a line of 6 px came back in a box of 16 px. A line
 * that stays a second or more and is smaller than SMALL_TEXT of the frame's height is reported.
 *
 * The reader is not where reading ends: on synthetic renders it read dark text from 7 to 9 px of font size (1.0% to
 * 1.2% of a 720 px frame, 0.5% to 0.6% of a 1280 px one), grey thin text a step later. A person on a phone needs more,
 * so the floor is a viewer's, and everything under it that the reader saw is measured; text under the reader's own
 * floor is not seen at all.
 */
import type { TextCue, TextTrack } from '../text/types';
import type { Problem, Resolved } from '../types';
/** A line smaller than this share of the frame's height (font size, about one em) is hard to read on a phone. */
export declare const SMALL_TEXT = 0.018;
export interface ShotText {
    at: string;
    id: string;
    /** Seconds of the render the shot covers. */
    seconds: [number, number];
    /** Lines measured: read, on screen a second or more inside the shot, MEASURED_FROM characters or more. */
    lines: number;
    /** The smallest and the median size of those lines, as a share of the frame's height. */
    smallest?: number;
    median?: number;
}
/** The font size of a line as a share of the frame's height: from its width, never above the height of its box. */
export declare const lineSize: (cue: Pick<TextCue, "text" | "box" | "size">, width: number, height: number) => number | undefined;
/** Per shot, the sizes of the lines the reader read in it; a warning for each shot whose lasting text is small. */
export declare const shotTextSizes: (resolved: Resolved, text: TextTrack) => {
    shots: ShotText[];
    problems: Problem[];
};
