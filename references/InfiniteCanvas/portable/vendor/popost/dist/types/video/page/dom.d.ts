/**
 * Builds the page's DOM once from the resolved timeline. Every element keeps its static CSS in a string; applyFrame
 * rewrites the whole inline style (static + per-frame part) on every call, so nothing carries over between frames.
 */
import type { Resolved } from '../types';
import type { SceneNode } from './scene';
import { type WordNodes } from './words';
export interface SegmentNode {
    layer: HTMLElement;
    layerCss: string;
    img?: HTMLImageElement;
    imgCss: string;
    /** Directional blur of whip transitions: an SVG filter per layer, referenced as url(#filterId). */
    smear: SVGFEGaussianBlurElement;
    filterId: string;
    /** A scene base, or the overlay of a picture or video base (SceneNode.overlay): its frame and the animations it is driven by. */
    scene?: SceneNode;
}
export interface ItemNode {
    el: HTMLElement;
    css: string;
    /** The display value when shown. */
    display: string;
    /** The item's drop shadow as a CSS filter function, or ''; applyFrame puts it before the blur of a motion. */
    shadow: string;
    /** One span per character when the item types its text; empty otherwise. */
    chars: HTMLElement[];
    /** A text item's block of lines (what layout() measures). */
    block?: HTMLElement;
    img?: HTMLImageElement;
    /** A caption cue that follows the words: its tokens, restyled per frame (words.ts). chars are then its characters. */
    words?: WordNodes;
    /**
     * A window that moves (ResolvedItem.moves): css then leaves the box and the outline out, and applyFrame writes them
     * for the frame, and with a focus the place of the picture in the box of that frame (imgCss: the picture's static
     * CSS; size: a clip's own size, a picture's being read from it once decoded; border: its border's width in pixels,
     * which the full frame does not wear).
     */
    moving?: {
        imgCss: string;
        fit: 'cover' | 'contain';
        focus?: [number, number];
        size?: {
            width: number;
            height: number;
        };
        border: number;
    };
}
export interface StageNodes {
    /** The canvas in the page: layout() measures against it. */
    stage: HTMLElement;
    segments: SegmentNode[];
    overlay: HTMLElement;
    overlayCss: string;
    items: ItemNode[];
    /** The pictures of image bases and image items (decoded once by prepare). Video pictures change with the frame. */
    images: HTMLImageElement[];
    /** The pictures with a focus whose size is known only once decoded (image bases and items): placeFocus places them. */
    focused: FocusedPicture[];
    /** Set by applyFrame: a scene on screen may look different on the next frame although the stage's markup is the same. */
    live: boolean;
    /** Set by applyFrame: the scenes on screen (segment index) and the time each was put at, in seconds. */
    shown: {
        segment: number;
        seconds: number;
    }[];
}
/** A picture whose focus is placed once its size is known: a segment's (its static CSS changes) or an item's. */
export interface FocusedPicture {
    img: HTMLImageElement;
    focus: [number, number];
    fit: 'cover' | 'contain';
    box: [number, number];
    segment?: SegmentNode;
}
/** A CSS string literal. */
export declare const cssString: (s: string) => string;
/** @font-face rules of the font materials: one face per file, used for every weight (a static font is not made bolder). */
export declare const fontFaceCss: (r: Resolved) => string;
/** Builds viewport > stage > (segment layers, overlay, items) inside root, and the font declarations in head. */
export declare const buildStage: (doc: Document, root: Element, r: Resolved, scale: number) => StageNodes;
/**
 * Places every decoded picture with a focus (prepare calls it each time a picture is decoded): a segment's picture
 * through its static CSS, which applyFrame writes on every frame; an item's picture, whose style no frame rewrites,
 * directly.
 */
export declare const placeFocus: (nodes: StageNodes) => void;
