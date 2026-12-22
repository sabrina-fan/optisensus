/** Edit distance and the nearest allowed word, for "did you mean" fixes. */
export declare const editDistance: (a: string, b: string) => number;
/** The allowed word nearest to s, when it is close enough to be a likely typo (at most a third of its letters differ). */
export declare const closest: (s: string, allowed: readonly string[]) => string | undefined;
