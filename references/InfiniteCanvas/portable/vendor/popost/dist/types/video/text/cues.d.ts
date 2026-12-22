import type { TextCue, TextSample, TextTrack } from './types';
/** Levenshtein distance, two rows. */
export declare const editDistance: (a: string, b: string) => number;
export declare const sameText: (a: string, b: string) => boolean;
type Bare = Omit<TextCue, 'role'>;
/**
 * Words that stay on one line through much of the video, read in pieces: a reader splits a word's time where its look
 * changes (a plate behind the marked word of a bar), reads neighbours as one line while neither is marked ("Setup
 * Results"), drops a letter now and then ("Result"), and may place a marked word's box higher. Pieces at one place
 * (boxes overlapping) with alike words are one word; a piece that holds two or more words side by side gives its time
 * to each. Words make a line when their centres are within half a line and their sizes alike. When a line has two
 * words or more, apart, each on screen for 80% of the line's time and the line for 40% of the video, its pieces are
 * replaced by one cue per word: the reading seen most (the longer on a tie), the box nearest the line's centre, the
 * line's whole time.
 */
export declare const mergeRowPieces: (cues: readonly Bare[], total: number) => Bare[];
/**
 * samples: in frame order, every step frames. total: the video's frame count. A cue seen in a single sample with low
 * confidence is dropped: one-off readings are mostly noise.
 */
export declare const buildCues: (samples: TextSample[], opts: {
    step: number;
    total: number;
    fps: number;
}) => TextTrack;
export {};
