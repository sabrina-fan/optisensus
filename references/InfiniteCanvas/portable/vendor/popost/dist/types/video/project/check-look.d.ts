/**
 * Checks of how things look: gradients, text styles and their spans, the look of an item (loop, mask), font materials.
 */
import type { Fill, Problem, TextSpanStyle, TextStyle, VisualTrack } from '../types';
import { type CheckContext } from './check-common';
/** Text smaller than this share of the canvas height is hard to read on a phone. */
export declare const MIN_TEXT_SIZE = 0.022;
/** Font files a page can declare. */
export declare const FONT_EXTENSIONS: string[];
/** A gradient's stops must not go back. */
export declare const checkFill: (fill: Fill, at: string) => Problem[];
/** Spans against the text they style: inside it (counted by code point) and not overlapping. */
export declare const checkSpans: (spans: readonly TextSpanStyle[] | undefined, text: string, at: string, what: string) => Problem[];
/** A text style object: readable size, and its spans against the text. Named styles were checked by the schema. */
export declare const checkTextStyle: (ctx: CheckContext, style: string | TextStyle | undefined, text: string | undefined, at: string, what: string) => Problem[];
/** What every visual item may carry: a loop, a fill, a mask. */
export declare const checkLook: (t: VisualTrack, at: string) => Problem[];
/** Every font material has a file with a font extension (that it exists is checked with the other files). */
export declare const checkFonts: (ctx: CheckContext) => Problem[];
