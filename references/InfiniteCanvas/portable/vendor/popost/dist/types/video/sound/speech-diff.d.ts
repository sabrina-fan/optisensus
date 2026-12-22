/**
 * How what a clip said differs from its script, word by word, in the four ways a speaker gets a line wrong: a word
 * left out, a word said besides, a word said twice ("音效、音效"), and a word said in place of another ("背景音乐" said
 * as "配乐"). The words are those of comparedWords (a Latin word, or one CJK character). A repetition is a run of one
 * to four heard words said again right after itself where the script does not say it twice; it is taken out first, so
 * that it is not mistaken for a substitution. The rest is aligned in order (the longest common subsequence): between
 * two words said as written, script words and heard words both left over are a substitution, script words alone are
 * missing, heard words alone are extra.
 */
/** The pairs (script word, heard word) of a longest common subsequence: what was said, in order. */
export declare const commonPairs: (a: readonly string[], b: readonly string[]) => [number, number][];
export interface SpeechDiff {
    /** Script words not said at all, and heard words that are neither in the script nor a repetition or a substitution. */
    missing: string[];
    extra: string[];
    /** Runs of words said twice where the script says them once, as heard. */
    repeated: string[];
    /** Script words said as other words: what the script has, and what was heard in its place. */
    said: {
        script: string;
        heard: string;
    }[];
}
/** The difference of the heard words from the script's (both as comparedWords gives them). */
export declare const speechDiff: (script: readonly string[], heard: readonly string[]) => SpeechDiff;
