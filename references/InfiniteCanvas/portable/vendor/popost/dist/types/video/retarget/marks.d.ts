import type { CaptionLook } from '../text/types';
import type { TextSpanStyle } from '../types';
/** A caption line without its marks; marks: the marked characters, from .. to-1 by code point, as text spans count. */
export interface MarkedLine {
    text: string;
    marks: [number, number][];
}
export declare const unmark: (line: string) => MarkedLine;
/** The colour of marked words on letters of `letters` colour: the reference's highlight, or one that stands out. */
export declare const highlightColour: (look: CaptionLook | undefined, letters: string | undefined) => string;
/** The spans that draw a line's marked characters in a colour. */
export declare const markSpans: (marks: [number, number][], color: string) => TextSpanStyle[];
