/** CSS helpers the page's builders share: numbers, elements, and how a part of a text looks. */
import type { ResolvedTextStyle, TextSpanStyle } from '../types';
export declare const n4: (v: number) => string;
export declare const px: (v: number) => string;
/** A picture's own size and the size of the box it is drawn in, in the same units (pixels). */
export interface Placement {
    width: number;
    height: number;
    boxWidth: number;
    boxHeight: number;
    fit: 'cover' | 'contain';
}
/**
 * object-position of a picture with a focus (types.ts Focus): the crop centred on that point of the picture, clamped at
 * its edges (timeline/clock.ts fitRect). Nothing for the middle, the browser's default, nor while the picture's size is
 * not known yet (a picture is placed once it is decoded, dom.ts placeFocus).
 */
export declare const focusCss: (focus: readonly [number, number] | undefined, at: Placement | undefined) => string;
export declare const element: <K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, css: string, parent: Element) => HTMLElementTagNameMap[K];
/** A background behind characters; edges: which outer sides get the padding and the rounded corners. */
export declare const backgroundCss: (bg: NonNullable<ResolvedTextStyle["background"]>, size: number, left: boolean, right: boolean) => string;
/** Colour, weight and slant of characters set by a span. */
export declare const spanCss: (span: TextSpanStyle | undefined) => string;
