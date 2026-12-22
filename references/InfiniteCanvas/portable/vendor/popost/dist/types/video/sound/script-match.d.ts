/** The tokens of a text as they are compared: comparedWords with every number in digits, one digit a token. */
export declare const spokenTokens: (text: string) => string[];
/**
 * How much speech a run of tokens is: a CJK character or a digit is one unit, any other word two. A run said twice, or
 * heard besides the script, counts from MIN_RUN_UNITS: three characters, or two words. Shorter ones are what speakers
 * and recognisers do by themselves ("好的好的", "I I think", an "嗯" at the end).
 */
export declare const MIN_RUN_UNITS = 3;
export declare const unitsOf: (tokens: readonly string[]) => number;
/** Tokens joined back into text: a space only between two Latin or digit words. */
export declare const joinedTokens: (tokens: readonly string[]) => string;
/**
 * Two runs of the same length are the same words as a recogniser hears them: the first and the last token are equal
 * and at most one token in four differs (a homophone inside the phrase).
 */
export declare const alike: (a: readonly string[], b: readonly string[]) => boolean;
/** Where a run is in a text, as a recogniser hears it (alike): the index of its first token, or -1. */
export declare const findRun: (text: readonly string[], run: readonly string[], from?: number) => number;
/** A run of heard tokens said again right after itself: `at` is where the second saying starts, `length` its tokens. */
export interface SaidAgain {
    at: number;
    length: number;
}
/**
 * The runs said twice in a row where the script does not say them twice: heard[at - length .. at) and
 * heard[at .. at + length) are the same words (alike), at least MIN_RUN_UNITS long. The longest run at each place
 * wins; of words said three times, each further saying is one more.
 */
export declare const saidAgain: (script: readonly string[], heard: readonly string[]) => SaidAgain[];
export interface Alignment {
    /** Script token i was heard as heard token j, as written. */
    pairs: [number, number][];
    /** Script token i was heard as another token j (a homophone, a misheard word): neither missing nor besides. */
    said: [number, number][];
    /** Script tokens with nothing heard in their place, and heard tokens with nothing of the script in theirs. */
    missing: number[];
    extra: number[];
}
/** The heard tokens against the script's, in order. */
export declare const align: (script: readonly string[], heard: readonly string[]) => Alignment;
/** Indexes in a row as runs: [first, last] of each. */
export declare const runsOf: (indexes: readonly number[]) => [number, number][];
/** How a line of a script was heard: the share of its tokens said as written, and what of it was not heard at all. */
export interface LineHeard {
    tokens: number;
    matched: number;
    share: number;
    /** Tokens of the line with nothing heard in their place, as runs of the line's own indexes (from 0). */
    gaps: [number, number][];
}
/** Under this share of its tokens said as written, a line was not said: a recogniser's slips stay well above it. */
export declare const LINE_FLOOR = 0.5;
/** What is wrong with how a line was heard: nothing, not said, or words of it not heard (where: its start, end or inside). */
export type LineFault = {
    kind: 'missing';
} | {
    kind: 'cut';
    where: 'start' | 'end' | 'inside';
    words: string;
};
export declare const lineFault: (line: readonly string[], heard: LineHeard) => LineFault | undefined;
/** Each line of a script (its tokens) as it was heard, from an alignment of all the lines' tokens in order. */
export declare const linesHeard: (lines: readonly (readonly string[])[], a: Alignment) => LineHeard[];
