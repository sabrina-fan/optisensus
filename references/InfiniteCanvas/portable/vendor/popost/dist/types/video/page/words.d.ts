/**
 * Text that follows the words (a caption cue with ResolvedItem.words): built once, restyled on every frame from n alone.
 *
 * Nothing may move when a token changes look, so each token is an inline-block that holds two copies of its characters:
 * an invisible one in the flow, set at the heavier of each character's own weight and the spoken weight (it gives the
 * token its room, so the layout is the same on every frame), and the visible one in a layer laid over that room, centred
 * in it. The spoken background is a box outside the flow, around the room; the spoken scale is a transform of the layer
 * and the box. Stacking inside the item (its element is a stacking context): the spoken token's box (z 0), below every
 * other token and the text between tokens (z 1), below the spoken token's characters (z 2): the box never covers a
 * neighbour and a larger spoken token stays on top.
 */
import type { ResolvedItem, ResolvedTextStyle } from '../types';
export interface TokenNode {
    /** The visible characters of the token, over its room. */
    layer: HTMLElement;
    layerCss: string;
    /** The box behind the token while it is spoken (only with a spoken background). */
    box?: HTMLElement;
    boxCss: string;
}
export interface WordNodes {
    /** Every visible character, in the order of the text (by code point). */
    chars: HTMLElement[];
    /** Static CSS of each character: the look of its span. */
    charCss: string[];
    /** The token a character belongs to; for a character between tokens (gap), the token before it (-1: none). */
    owner: {
        token: number;
        gap: boolean;
    }[];
    tokens: TokenNode[];
}
/** The characters of item.text inside run: tokens as rooms with layers, the text between them above the spoken box. */
export declare const buildWords: (doc: Document, item: ResolvedItem, s: ResolvedTextStyle, size: number, run: HTMLElement) => WordNodes;
/**
 * The look of every token at frame n (presets/spoken.ts) and the first shown characters. A character between tokens
 * takes the "past" look of the token before it once that token is past, and the base look otherwise.
 */
export declare const applyWords: (w: WordNodes, item: ResolvedItem, n: number, shown: number) => void;
