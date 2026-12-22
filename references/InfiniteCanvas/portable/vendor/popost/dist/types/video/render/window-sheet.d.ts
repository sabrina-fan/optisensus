/**
 * The window of one clip or picture as it is shown: the part of the video its box covers, drawn at a few moments of its
 * play side by side, above the whole picture of its file with the part the box keeps outlined. For a window that crops
 * ("fit": "cover" in a box of other proportions), it shows what is kept and what is cut, so that whoever looks can
 * judge whether the shot's focus is inside and move the crop ("focus") when it is not. A base under an overlay that
 * leaves an opening over it is shown through that opening.
 */
import type { Runtime } from '../../runtime';
import type { Box } from '../types';
/** count frames spread over [start, end): the middle of each of count equal parts. */
export declare const windowMoments: (start: number, end: number, count: number) => number[];
export interface WindowSheet {
    out: string;
    frames: number[];
    /** The source frame of the picture under the strip (a clip's, at the middle moment). */
    sourceFrame?: number;
    /** The share of the picture's width and height the box keeps, and the outline on it in its pixels [x, y, w, h]. */
    kept: [number, number];
    outline: [number, number, number, number];
    size: {
        width: number;
        height: number;
    };
    /** A base seen through the opening its overlay leaves: the opening at each moment (fractions of the canvas; none: the picture is hidden). */
    opening?: {
        frame: number;
        box?: Box;
    }[];
    /** The subject the use names (types.ts Subject), and its box on the picture shown under the strip, drawn in cyan. */
    subject?: {
        what: string;
        box: Box;
    };
}
/**
 * Writes the sheet of the window `id` (a video or image track, or a segment whose base is a picture or footage) to out,
 * a JPEG. A segment whose overlay leaves an opening over its footage (render/openings.ts) is shown through that
 * opening: the strip is the opening, the outline the part of the picture it shows. projectDir and out: as the user
 * typed them.
 */
export declare const windowSheet: (rt: Runtime, o: {
    projectDir: string;
    id: string;
    out: string;
    count?: number;
}) => Promise<WindowSheet>;
