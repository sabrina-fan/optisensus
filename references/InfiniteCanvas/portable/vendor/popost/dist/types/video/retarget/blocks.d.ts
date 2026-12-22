/** Where a shot lies: its segment, a name of its own, and its frames in the segment when it shares it. */
export interface ShotSpan {
    id: string;
    key: string;
    from?: number;
    to?: number;
}
/** For every shot (from 0) the shot its block starts with: itself, or the first shot of the clip it plays on. */
export declare const shotBlocks: (shots: readonly unknown[], keepCuts?: boolean) => number[];
