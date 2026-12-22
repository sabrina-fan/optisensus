import { type Frame, type Lab, type Rect, type Seen } from './frame';
import { type Group } from './strokes';
import type { CaptionLook } from './types';
/** A part's colour is given only from this confidence up; below it, the part is said to be unsure. */
export declare const SURE = 0.6;
/**
 * Distance for colours just past a stroke: lightness counts fully, hue and saturation at 0.4. Video keeps colour at
 * half the resolution of lightness (4:2:0), so a thin outline's colour bleeds into its neighbours while its lightness
 * stays sharp: a dark blue outline next to yellow letters is seen anywhere from blue to grey.
 */
export declare const dEdge: (a: Lab, b: Lab) => number;
export type Dir = 'up' | 'down' | 'left' | 'right';
export type Edges = Record<Dir, Seen[]>;
/** Lightness differences across the strokes (above minus below, left minus right), for a shadow. */
interface Pairs {
    v: number[];
    h: number[];
}
/** What lies around a candidate's strokes on one line. */
export interface LineSurround {
    edges: Edges;
    thick: number[];
    pairs: Pairs;
    beyond: Pairs;
    ground: boolean;
}
/** What surrounds the strokes of one candidate colour, over the lines it is told on (all it was found on, or `told`). */
export interface Surround {
    group: Group;
    /** Stroke pixels per line it is told on. */
    strokes: number[];
    /** The stroke pixels themselves, by line (empty where it was not found). */
    px: number[][];
    edges: Edges;
    cons: Record<Dir, number>;
    /** The colour just past the strokes, all directions together. */
    around: Lab;
    /** 0..1: the same colour on all four sides (how consistent it is, the four sides together), 0 when the sides differ. */
    enclosed: number;
    /** Below or right of the strokes only: a shadow. */
    shadow?: Dir;
    /** How far the colour around goes on, up and down, in pixels (median). */
    thickness: number;
    /**
     * The colour also covers wide stretches just above or below the line on half the lines or more: the picture behind
     * the line, seen between its letters and inside their counters (where the letters enclose it), not a fill.
     */
    ground: boolean;
    /** What lies around the strokes line by line (undefined where the colour was not found), for a look at some lines only. */
    perLine: (LineSurround | undefined)[];
    /** Past the colour around the strokes, the side that is darker everywhere: a shadow under an outline. */
    shadowBeyond?: Dir;
    /** The lines it is told on when its colour is the picture's on the others (letters of a page's colour, outlined). */
    told?: number[];
}
/** The picture just around each line, outside its box: beside it when there is room (another line may lie above or below), else all round. */
export declare const pictureAround: (frames: Frame[], boxes: Rect[]) => Lab[][];
/** A colour is the picture's when it is the picture's around half the lines or more. */
export declare const isPicture: (around: Lab[][], lab: Lab) => boolean;
/** What surrounds a candidate on some lines only. */
export interface Partial4 {
    lines: number[];
    enclosed: number;
    thickness: number;
    edge: Seen[];
}
/**
 * A colour that encloses the letters and is also the picture around most lines (a black outline in a dark video) is
 * still an outline when it encloses them on the lines where the picture cannot be what is seen around the strokes:
 * where the picture is another colour, or where it is the letters' own colour (white letters over a white page, kept
 * apart from it by their outline only). Those lines (two or more, a fifth of the lines or more), how enclosed the
 * candidate is on them, and how thick the layer is there; undefined when there are too few such lines.
 */
export declare const offPicture: (s: Surround, around: Lab[][]) => Partial4 | undefined;
/** The colours that recur in the lines' boxes (on `least` lines or more), with what surrounds each. */
export declare const candidatesOf: (frames: Frame[], boxes: Rect[], least: number) => Surround[];
/** How the letters were told: the fill's surroundings, for the highlight to compare with. */
export interface Letters {
    look: CaptionLook;
    fill?: Surround; /** The lines the outline was told on, when it has the picture's colour. */
    part?: Partial4;
}
/** The letters without a plate: outline, shadow or plain, the fill's colour and how sure each part is. */
export declare const lettersOf: (frames: Frame[], boxes: Rect[], all: Surround[], around: Lab[][]) => Letters;
export {};
