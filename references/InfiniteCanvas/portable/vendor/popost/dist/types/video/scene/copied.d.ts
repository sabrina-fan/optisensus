/**
 * The reference's own content repeated in the new video: a figure the reference showed that no source of the project
 * holds (its star count claimed for another product), or a phrase of its on-screen text word for word (its demo page
 * redrawn with its words). The reference gives a video its layout and its motion, not its content. Text the request
 * or a source of the project also holds belongs to the new video too (a product name both share) and is not reported.
 * The figures are matched as the number check matches them (numbers.ts); a phrase is at least six CJK characters or
 * three words in a row, very common words, punctuation and case left out. Pure.
 */
import { type Figure } from './numbers';
/** A line of the reference's on-screen text and the shot (from 0) it was on screen in. */
export interface ReferenceLine {
    shot: number;
    text: string;
}
/** What a text repeats of the reference: the figure as shown or the words as written, and the reference's line it came from. */
export interface Repeat {
    shown: string;
    line: ReferenceLine;
}
/**
 * A checker for one reference and one project. sources: the texts of the project's sources and its request (numbers.ts
 * projectTexts, and texts given besides); sourceValues: their values, as the number check reads them.
 */
export declare const repeatsOf: (reference: readonly ReferenceLine[], sources: readonly string[], sourceValues: Float64Array) => {
    figures: (untraced: readonly Figure[]) => (Repeat & {
        figure: Figure;
    })[];
    phrases: (text: string) => Repeat[];
};
export type Repeats = ReturnType<typeof repeatsOf>;
