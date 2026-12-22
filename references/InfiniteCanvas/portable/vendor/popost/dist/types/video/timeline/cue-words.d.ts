/**
 * A caption cue that follows the words: each unit of its text (src/align tokenize) gets the characters it covers and the
 * frames it is spoken on, by aligning the cue's text to the tokens spoken inside the cue's span (alignScript, forgiving:
 * a misheard or missing word is placed between its neighbours). Pure: check and resolve share it.
 */
import type { ResolvedWord } from '../types';
import { type PlacedToken } from './words';
/**
 * Characters from .. to-1 (by code point, as text spans count) of every unit of a text, in the order tokenize gives
 * them: a run of Latin letters or digits is one unit, any other character tokenize keeps is one unit by itself.
 */
export declare const unitRanges: (text: string) => {
    from: number;
    to: number;
}[];
export interface CueWords {
    words: ResolvedWord[];
    /** Share of the cue's units heard as written inside its span (src/align matchedShare); 0 when nothing was spoken there. */
    matchedShare: number;
    /** The tokens spoken inside the span, joined, for messages. */
    heard: string;
}
/**
 * The words of a cue shown on frames start .. end-1: its units matched to the tokens that overlap those frames. Times
 * outside the cue are pulled to its edges. With no token spoken there, the units share the cue's frames evenly.
 */
export declare const cueWords: (text: string, start: number, end: number, tokens: readonly PlacedToken[]) => CueWords;
