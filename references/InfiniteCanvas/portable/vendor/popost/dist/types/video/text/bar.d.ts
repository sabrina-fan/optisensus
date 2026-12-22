/**
 * A bar: words side by side in one row that stay on screen together through much of the video (the sections of a
 * video, a menu), laid on in the edit, often with the current one marked by another colour or a plate. It is design
 * text a re-make draws, not a watermark. A plain account mark is often words side by side too ("@name · platform"), so a
 * row is a bar when the frames show the mark moving between its words (measureBars), or, with no mark found, when it
 * has three or more words spread over most of the width (the reading alone, in cues.ts) and the picture under it
 * changes while it stays; a row whose look never changes stays a watermark. The frames also say which word was marked
 * when (BarInfo.highlighted).
 *
 * Only words the reader read as separate lines make a row; a bar read as one line ("Intro  Setup  Results") stays one
 * cue and keeps the role the rules give it.
 */
import type { Runtime } from '../../runtime';
import type { Lab } from './frame';
import type { TextCue, TextTrack } from './types';
/** A word of a bar: its row (0 for the highest bar), its place in the row from the left, and how many words the row has. */
export interface BarInfo {
    row: number;
    at: number;
    of: number;
    /** Source frames (from, to) on which this word was the marked one, when the frames were looked at. */
    highlighted?: [number, number][];
}
type Bare = Omit<TextCue, 'role'>;
/** Rows of two or more cues side by side, each from left to right, the highest row first. */
export declare const rowsOf: <T extends Bare>(cues: readonly T[]) => T[][];
/** A bar as describe and a re-make read it: its words from the left, and in each shot the word marked there (-1: none). */
export interface Bar {
    words: TextCue[];
    marked: number[];
}
/**
 * The bars of a track, the highest first. A shot's marked word is the one marked over more than half of the shot; a bar
 * whose frames were not looked at marks none.
 */
export declare const barsOf: (cues: readonly TextCue[], shots: readonly {
    start: number;
    end: number;
}[]) => Bar[];
/** Shots by the word they mark, in runs: "Intro" shots 1-3, "Setup" shots 4-6 (shots counted from 1). */
export declare const markedText: (bar: Bar) => string;
/** Words a reader read apart that may be a bar without a mark: three or more in a row spread over this share of the width. */
export declare const MIN_BAR_WORDS = 3;
export declare const BAR_SPREAD = 0.5;
/** The share of the width a row spans, from its first word's left edge to its last word's right edge. */
export declare const spreadOf: (row: readonly Bare[]) => number;
/** A row that is a bar from the reading alone, until the frames say otherwise: three or more words, spread wide. */
export declare const wideRow: (row: readonly Bare[]) => boolean;
export declare const barWhy: (row: readonly Bare[], moves?: string[]) => string;
/**
 * Which word of a row is marked at each look: the one whose box differs from every other word's by MARKED or more
 * while the others are alike (within half of it), and whose colour is not weaker than theirs (one plain word among
 * marked ones is not a mark); of two words, the one with the stronger colour when they differ by MARKED. -1 when no
 * word, or more than one, stands out.
 */
export declare const markedAt: (looks: Lab[][]) => number[];
/**
 * The track with its bars looked at in the frames: a row whose mark moves between its words is a bar, its words with
 * the frames each was marked on; a wide row with no mark stays a bar only when the picture under it changes; any other
 * row is a watermark (the role it has, or the one it gets back).
 */
export declare const measureBars: (rt: Runtime, video: string, track: TextTrack) => Promise<TextTrack>;
export {};
