/**
 * What the measured look of the source's captions (text/look.ts) says of a fill: how many lines mark a word or two,
 * against the share of the source's lines that had a highlighted word, and whether the lines are asked to build word
 * by word when the source showed each line whole. Pure.
 */
import type { Problem } from '../types';
import type { CaptionLook } from '../text/types';
export declare const captionLookProblems: (look: CaptionLook | undefined, fill: {
    captions?: unknown;
    captionReveal?: unknown;
}) => Problem[];
