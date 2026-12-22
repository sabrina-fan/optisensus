/**
 * Named text styles. A text item's "style" is one of these names or a TextStyle object (merged over BASE_TEXT_STYLE).
 */
import type { ResolvedTextStyle, Shadow, TextSpanStyle, TextStyle } from '../types';
export declare const DEFAULT_FONT = "\"Noto Sans CJK SC\", \"Noto Sans SC\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif";
export type FullTextStyle = ResolvedTextStyle;
/** What a TextStyle object is merged over, and the style of a text item without one. */
export declare const BASE_TEXT_STYLE: FullTextStyle;
/** Line height of text as a multiple of the font size, when the style does not say. */
export declare const DEFAULT_LINE_HEIGHT = 1.25;
/** A text shadow's blur and offset when the style gives only some of them, as fractions of the font size. */
export declare const TEXT_SHADOW_DEFAULTS: {
    readonly blur: 0.12;
    readonly x: 0.04;
    readonly y: 0.06;
};
export declare const TEXT_STYLE_NAMES: readonly ["headline", "subtitle", "label", "caption"];
export type TextStyleName = (typeof TEXT_STYLE_NAMES)[number];
/**
 * Sizes are fractions of the canvas height (0.065 = 125 px on a 1920 px tall canvas); stroke width, padding and radius
 * are fractions of the font size. The stroke is painted under the fill, so half of its width shows outside the glyphs.
 */
export declare const TEXT_STYLES: Readonly<Record<TextStyleName, FullTextStyle>>;
export declare const isTextStyleName: (s: string) => s is TextStyleName;
/** A shadow with its blur and offsets filled in from defaults. */
export declare const fullShadow: (s: Shadow, d: {
    blur: number;
    x: number;
    y: number;
}) => Required<Shadow>;
/** The full style of a text item: a named style, or an object merged over the base style. */
export declare const textStyle: (style: string | TextStyle | undefined) => FullTextStyle;
/** A run of text with the span that styles it (none: the item's own style). */
export interface TextPart {
    text: string;
    span?: TextSpanStyle;
}
/**
 * The text cut at the spans' edges, in order, counting by code point (Array.from), so a CJK character or an emoji is
 * one. Spans are assumed not to overlap (check refuses that); one that runs past the end is cut there.
 */
export declare const textParts: (text: string, spans: readonly TextSpanStyle[] | undefined) => TextPart[];
/** A CSS font-family list with every family that names a font material quoted, so an id like "1brand" still matches. */
export declare const quoteFamilies: (font: string, families: ReadonlySet<string>) => string;
