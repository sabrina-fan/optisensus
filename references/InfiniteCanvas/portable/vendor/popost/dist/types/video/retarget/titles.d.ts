import type { TextTrack } from '../text/types';
import type { Box, Measure, Problem, TextStyle, Track } from '../types';
/**
 * One place: the box the reader gave the reference's line and the line's height (fractions of the canvas), on frames
 * from .. to-1 of its shot, counted from the shot's first frame.
 */
export interface WordPlace {
    box: Box;
    size: number;
    from: number;
    to: number;
}
/** Places a shot keeps at most: a shot with more large lines is a page of text, which a scene draws. */
export declare const MAX_PLACES = 6;
/**
 * The reference's titles by shot, with what they said: each in the shot that shows most of it (by more than half a
 * reading step, describe/kind.ts shownIn), in the order they appear, the higher first.
 */
export declare const titlePlaces: (m: Pick<Measure, "shots">, text: TextTrack | undefined) => {
    place: WordPlace;
    text: string;
}[][];
/**
 * The box new words are set in and their alignment: the reference's line height (one line, with room) around its
 * centre, as wide as the canvas allows on the side the reference's line keeps to. A line about the middle grows both
 * ways; one on the left keeps its left edge; one on the right its right edge.
 */
export declare const wordBox: (p: WordPlace) => {
    box: Box;
    align: "left" | "center" | "right";
    size: number;
};
/** The style of a place's words: as legible as an unmeasured caption, at the reference's size, aligned as it was. */
export declare const wordStyle: (p: WordPlace) => TextStyle;
/**
 * The text items of a shot's words, during its segment. time: a frame of the reference's shot, counted from its start,
 * as a frame of the segment; length: the segment's frames. An empty line leaves its place empty.
 */
export declare const wordTracks: (segment: string, words: readonly string[], places: readonly WordPlace[], time: (frame: number) => number, length: number) => Track[];
/** A shot's "words": a list of lines, no more than its places, and none on a shot that keeps the reference's footage. */
export declare const wordProblems: (shot: Record<string, unknown>, at: string, places: number) => Problem[];
/**
 * A note naming the places a plan leaves without a line, in shots it fills with footage, a picture or a colour (a card
 * and a scene draw their own text; kept footage shows the reference's). undefined when every place has a line ("" counts).
 */
export declare const emptyWords: (shots: readonly Record<string, unknown>[], places: readonly WordPlace[][]) => string | undefined;
/** The reference's bar (text/bar.ts; the highest when there are several): its words' places from the left, and the word each shot marks (-1: none). */
export interface BarPlaces {
    places: {
        box: Box;
        size: number;
    }[];
    marked: number[];
}
/** The bar of a reference with what its words said, or undefined when it has none. */
export declare const barPlaces: (m: Pick<Measure, "shots">, text: TextTrack | undefined) => (BarPlaces & {
    texts: string[];
}) | undefined;
/** The box of bar word j: the room up to halfway to its neighbours (as much on its other side at the ends), at its line's height. */
export declare const barBox: (places: BarPlaces["places"], j: number) => {
    box: Box;
    size: number;
};
/**
 * The items of a bar: each word through the whole video ("bar-1" from the left), and over it, in each shot that marks
 * it, the word marked. segments: the project's, in order; total: the video's frames.
 */
export declare const barTracks: (bar: BarPlaces, words: readonly string[], segments: readonly {
    id: string;
    key?: string;
    from?: number;
    to?: number;
}[], total: number) => Track[];
/** A plan's "bar": a list of words, no more than the reference's bar has, and only when it has one. */
export declare const barProblems: (bar: unknown, places: number) => Problem[];
/** A note when the reference has a bar and the plan gives it no words. */
export declare const barNote: (bar: (BarPlaces & {
    texts: string[];
}) | undefined, given: unknown) => string | undefined;
