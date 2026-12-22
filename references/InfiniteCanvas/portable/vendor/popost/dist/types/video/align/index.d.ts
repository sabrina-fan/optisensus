/**
 * Forgiving alignment: the words of a script get times from the words a recogniser heard. The two never agree
 * exactly (a name is misheard, a word is dropped, a filler is added), and that must not fail: what matches takes the
 * recognised time, what does not is placed between its neighbours, and every token says how sure its time is.
 *
 * Tokens: one per CJK character, one per run of Latin letters or digits. Punctuation and spaces carry no time.
 */
import type { SpokenWord } from '../speech/types';
export interface AlignedToken {
    text: string;
    /** Frames: spoken on start .. end-1. */
    start: number;
    end: number;
    /** 1: heard as written. About 0.5: something else was heard in its place. About 0.2: nothing was heard; the time is interpolated. */
    confidence: number;
    matched: boolean;
}
export interface Alignment {
    tokens: AlignedToken[];
    /** Share of the script's tokens that were heard as written. */
    matchedShare: number;
    /** Mean confidence of the tokens' times. */
    confidence: number;
}
/** The timed units of a text, lower-cased. */
export declare const tokenize: (text: string) => string[];
/**
 * script: the text as written (its spoken form, when a name has one). words: what was heard, in frames.
 * Returns one token per unit of the script, in order, with times that never run backwards.
 */
export declare const alignScript: (script: string, words: SpokenWord[]) => Alignment;
/**
 * Where a phrase of the script is spoken: the frames of its first and last token. occurrence counts from 1.
 * undefined when the phrase is not in the script that many times.
 */
export declare const findPhrase: (alignment: Alignment, phrase: string, occurrence?: number) => {
    start: number;
    end: number;
    confidence: number;
    index: number;
} | undefined;
/** How often a phrase occurs in a script, for error messages about an ambiguous or missing phrase. */
export declare const countPhrase: (script: string, phrase: string) => number;
