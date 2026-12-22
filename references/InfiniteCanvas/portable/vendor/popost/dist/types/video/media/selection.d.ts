/** Sorted, distinct frame numbers; adjacent frames use one between() term. */
export declare const pickExpression: (frames: readonly number[]) => string;
/** Bound individual command arguments without changing any selected frame. */
export declare const frameChunks: (frames: readonly number[], most?: number) => number[][];
