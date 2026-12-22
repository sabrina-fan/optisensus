/**
 * The frames readback reads (T014). Readback knows from the project when every text is on screen, so it reads each
 * text item where it stands whole, and each shot the same way, clear of the transitions, for the text its scene draws
 * (legibility.ts measures text per shot). A window wants a frame in the first fifth of a second after it settles and
 * one in the last fifth before it leaves, each in its own half: a line read once is dropped unless the reader is very
 * sure of it (text/cues.ts), and captions of 0.4 s read once were lost that way. The fewest frames that give every
 * window what it wants are read (the greedy on the wants' last frames, which is optimal), so items and shots that
 * meet share them; a frame that only starts windows then moves to the first one they all accept. At most
 * MAX_PER_SECOND frames a second of video are read, spread evenly over the chosen ones when that bites. One step for
 * the whole video, set by its shortest item, read 502 frames of a 100 s video with many captions under a second and
 * took 237 s at a CPU budget of 3.
 */
import type { Runtime } from '../../runtime';
import type { OnStage } from '../progress';
import type { TextReading } from '../text/index';
import type { TextReader } from '../text/types';
import type { Resolved, ResolvedItem } from '../types';
/** At most this many frames a second of video are read. */
export declare const MAX_PER_SECOND = 2;
/** Frames where a reading of a window counts (inclusive): the text has settled and has not started to leave. */
export interface Window {
    lo: number;
    hi: number;
}
/**
 * How many frames a reading stands for (text/cues.ts puts a cue's edges half of it out): the margin a reading keeps
 * from where its text stands whole, and a frame, so that a cue covers its item and stops short of the next one.
 */
export declare const readingSpan: (fps: number) => number;
/** The text items readback checks: text with words in it. */
export declare const readTextItems: (resolved: Resolved) => ResolvedItem[];
/** The frames to read, in order: per text item and per shot, shared where they can be, at most MAX_PER_SECOND a second. */
export declare const readbackFrames: (resolved: Resolved, total: number) => number[];
/**
 * Reads the given frames of a video whole (one pass of ffmpeg, the longer side at most 1280 px), as text/index.ts
 * reads its samples. step: how many frames a reading stands for, which puts a cue's edges half of it out.
 */
export declare const readFrames: (rt: Runtime, video: string, reader: TextReader, frames: readonly number[], o: {
    step: number;
    onStage?: OnStage;
}) => Promise<TextReading>;
