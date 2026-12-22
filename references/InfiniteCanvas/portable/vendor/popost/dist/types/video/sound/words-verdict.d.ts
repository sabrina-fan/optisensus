/** The share of the script's tokens a clip must say as written: the floor speech-check reports under (MATCH_FLOOR). */
export declare const WORDS_FLOOR = 0.8;
export interface HeardRun {
    words: string;
    start: number;
    end: number;
}
export interface WordsVerdict {
    verdict: 'passed' | 'failed';
    /** Tokens of the script heard as written, of all its tokens. */
    share: number;
    /** Runs heard besides the script (where in what was heard), and runs said twice in a row (the second saying): seconds of the clip. */
    extra: (HeardRun & {
        where: 'start' | 'end' | 'inside';
    })[];
    twice: HeardRun[];
    /** Runs of the script not heard, as text. */
    missing: string[];
}
type Word = {
    text: string;
    start: number;
    end: number;
};
type Range = readonly [number, number];
/** words: what was heard in the clip, in seconds of the clip, in order. */
export declare const wordsVerdict: (scriptText: string, words: readonly Word[], played?: readonly Range[]) => WordsVerdict;
/** What a failed verdict found, as a sentence part: "heard besides its script at its end: "…" (2.71 to 3.13 s of the clip)". */
export declare const verdictText: (v: WordsVerdict) => string;
export {};
