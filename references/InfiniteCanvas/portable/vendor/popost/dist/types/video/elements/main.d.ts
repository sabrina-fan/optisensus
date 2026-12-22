/**
 * What the reading of a shot says that the checks of a fill and a project compare a re-make with, apart from its
 * layout: its main picture (where it is and how big), whether it moves (a page that scrolls, a zoom, a pointer),
 * the style of the caption words drawn differently (a highlight) and how a caption line appears (its reveal). Pure.
 */
import type { Box } from '../types';
/** The kinds of layer that can be a shot's main picture. */
export declare const MAIN_KINDS: readonly string[];
/** The part of a layer these facts use. */
export interface LayerLike {
    id: string;
    kind: string;
    box: Box;
    moves?: string;
    enters?: string;
}
export interface MainPicture {
    box: Box;
    kind: string;
}
/** What a shot's reading gives the checks; kept in reference.facts.json so that the check of a project has it too. */
export interface ReadingExtras {
    /** The largest layer of kind screen, footage, picture, person or product that a re-make keeps or fills (not the platform's or the author's). */
    main?: MainPicture;
    /** What the reading says moves in the main picture, or that a pointer moves: the words, as the reader wrote them. */
    motion?: string;
    /** The reading's words for the caption words drawn differently; absent when it says none. */
    highlight?: string;
    /** The reading's words for how a caption line appears. */
    reveal?: string;
}
/**
 * Words that say a recording moves, in English and in Chinese (the reader may write either): scrolling, zooming,
 * panning, typing, clicking or tapping, swiping, going to another page.
 */
export declare const MOTION_WORDS: RegExp;
/** Words that say words or letters appear one at a time, in English and in Chinese. */
export declare const ONE_BY_ONE_WORDS: RegExp;
/** The main picture of some layers: the largest of the picture kinds. */
export declare const mainPicture: (layers: readonly LayerLike[]) => MainPicture | undefined;
/** What the layers say moves: the main picture's "moves" and "enters" that name a motion, and any pointer's "moves". */
export declare const motionOf: (layers: readonly LayerLike[]) => string | undefined;
/** The extras of a shot's reading as the template keeps it (design and content layers, the captions' style). */
export declare const extrasOf: (e: {
    design: readonly LayerLike[];
    content: readonly LayerLike[];
    captions?: {
        base?: string;
        highlight?: string;
        reveal?: string;
    };
}) => ReadingExtras;
/** The extras of a shot of reference.facts.json, whatever the file holds. */
export declare const extrasOfFacts: (s: unknown) => ReadingExtras;
