/**
 * Folding text for comparison: what a reader saw on screen and what a recogniser heard are compared after both are
 * folded the same way. Recognisers often write Chinese speech in traditional characters while the captions of the same
 * video are simplified (one development case: 0 of 3 to 4 of 10 characters of its real captions matched before
 * folding). Folding both sides maps traditional characters to simplified ones and lower-cases Latin letters; a wrong
 * or missing pair only merges or keeps apart two characters, on both sides alike.
 */
/** Traditional characters as simplified ones, Latin letters in lower case. */
export declare const fold: (text: string) => string;
