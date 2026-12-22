import { type Frame, type Lab, type Rect } from './frame';
import { type Surround } from './letters';
import type { CaptionHighlight } from './types';
/**
 * What a highlight is compared with: the fill's colour on each line, its stroke pixels when they are known already,
 * and what surrounds the fill (undefined for plain letters).
 */
export interface FillContext {
    fill: (Lab | undefined)[];
    px?: number[][];
    around?: Lab;
}
/**
 * Which characters of a line the highlight covers. ink: the columns of the line's letters (fill and highlight);
 * lit: the columns of the highlight; gap: the least gap between two words, in pixels.
 */
export declare const litChars: (text: string, ink: number[], lit: number[], gap: number) => boolean[];
/** The highlight of the lines, when one is found; texts[k] is what the reader read on line k. */
export declare const highlightOf: (frames: Frame[], boxes: Rect[], texts: string[], ctx: FillContext, candidates: Surround[], around: Lab[][]) => CaptionHighlight | undefined;
