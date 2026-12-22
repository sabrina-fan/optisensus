/**
 * How a caption line comes on screen: whole at once, or built up word by word or character by character. Measured,
 * not read from a description: the frames around the start of a few lines are held against the line as it stands
 * later (the frame the look was measured on). For every column of the finished line's letters, a frame has it when
 * most of that column's letter pixels already have the letters' colour:
 * - whole: from nothing to nine tenths of the columns within WHOLE_SECONDS (a cut, a fade, a pop);
 * - built: the columns arrive from one side in steps. Steps of about a character each are 'chars', larger ones
 *   'words';
 * - a line that moves or grows in (its columns come in no order) is 'whole': it is one line entering, not a build.
 * A line that is already there on the first frame looked at, or whose colour the picture behind it has too, says
 * nothing and is left out. The kind is the one most lines agree on, with the share that do.
 */
import type { Runtime } from '../../runtime';
import { type Frame, type Lab, type Rect } from './frame';
import type { CaptionLook, CaptionReveal, TextTrack } from './types';
/** Lines looked at, at most: the ones with the most characters. */
export declare const REVEAL_LINES = 6;
/** Per frame: the share of the finished line's ink columns that are there, and whether they fill it from one side. */
export interface Coverage {
    share: number;
    ordered: boolean;
}
/** The coverage of each frame against the finished line (final), inside the line's box; undefined when the finished line shows too little ink. */
export declare const coverageOf: (frames: Frame[], final: Frame, box: Rect, colours: Lab[]) => Coverage[] | undefined;
export type LineReveal = {
    kind: CaptionReveal['kind'];
    frames?: number;
} | undefined;
/** One line from its coverage, frame by frame; chars: its characters without spaces. Undefined when its start was not seen. */
export declare const lineReveal: (cover: Coverage[], chars: number, fps: number) => LineReveal;
/** The reveal most lines agree on. */
export declare const revealOf: (lines: LineReveal[], fps: number) => CaptionReveal | undefined;
/**
 * How the caption lines of a video come on screen, from the frames around the start of up to REVEAL_LINES lines; one
 * ffmpeg pass, the caption band only. Undefined when the letters' colour is not known or fewer than two starts are seen.
 */
export declare const measureReveal: (rt: Runtime, video: string, track: TextTrack, look: CaptionLook) => Promise<CaptionReveal | undefined>;
