import type { Ease } from '../types';
export type Box = {
    x: number;
    y: number;
    width: number;
    height: number;
};
export type Point = {
    x: number;
    y: number;
};
export type View = {
    width: number;
    height: number;
};
/** A plan that cannot be recorded, or a page that answered with an error: the message says what to change. */
export declare class CaptureError extends Error {
    name: string;
}
export type HighlightStyle = 'box' | 'underline' | 'spot';
/** The steps that direct the viewer's eye; the plan's other steps are in index.ts. */
export type DirectStep = {
    zoom: {
        to: string | [number, number, number, number];
        frames?: number;
        fill?: number;
        ease?: Ease;
    };
} | {
    highlight: {
        to: string;
        frames?: number;
        color?: string;
        pad?: number;
        style?: HighlightStyle;
    };
} | {
    clear: number;
} | {
    point: {
        to: string;
        frames?: number;
        ease?: Ease;
    };
} | {
    pointer: 'hide';
} | {
    type: {
        into: string;
        text: string;
        frames?: number;
    };
};
export declare const DEFAULTS: {
    readonly zoomFrames: 20;
    readonly fill: 0.7;
    readonly highlightFrames: 12;
    readonly color: "#e5342b";
    readonly pad: 6;
    readonly pointFrames: 18;
    readonly typeFrames: 30;
    /** A hover or a click moves a shown pointer to its element in this many frames first. */
    readonly moveFrames: 12;
    /** A click with a pointer shown: the press (the pointer dips, a ring grows and fades), the click after its second frame. */
    readonly pressFrames: 8;
};
/** The largest zoom: past it a page's pixels are mostly blur and the viewer loses where on the page they are. */
export declare const MAX_ZOOM = 3;
export type Camera = {
    s: number;
    x: number;
    y: number;
};
export declare const WHOLE: Camera;
export declare const isWhole: (c: Camera) => boolean;
/** What is wrong with one step of a plan, in words for whoever wrote it; the frame counts of hold and scroll are checked by the caller. */
export declare const stepProblems: (step: unknown, i: number) => string[];
/** The most frames a step records, for the plan's limit; hover and click count their pointer's move and press. */
export declare const stepFrames: (step: DirectStep | {
    hover: string;
} | {
    click: string;
}) => number;
/** The CSS window for a picture of width x height drawn zoom times larger: a 960x720 picture at zoom 1.5 lays the page out in 640x480. */
export declare const cssView: (width: number, height: number, zoom?: number) => View;
export interface ZoomPlan {
    camera: Camera;
    /** Where the page is scrolled at the end of the zoom. */
    scrollY: number;
    /** The scale that filling would need, before it was held between 1 and MAX_ZOOM. */
    wanted: number;
    /** With a caption band: how many window pixels of the box still lie under the band's top (absent when none do). */
    under?: number;
}
/**
 * The end of a zoom to a box given in page pixels: the scale that makes it fill `fill` of the window's width or height,
 * whichever limits (held between 1 and MAX_ZOOM), and the camera that puts its centre in the middle of the window. The
 * page scrolls only when the camera cannot reach the box from where the page is, and then as little as it must; the
 * camera never shows beyond the window, so a box at an edge of the page sits off the middle.
 * band: the top of the caption band in window pixels. The box then fills `fill` of the room above the band and is
 * centred in that room, so that the captions do not cover it; `under` says by how much it still reaches under the band
 * when the camera cannot do that (the box at the bottom of a page that scrolls no further, or taller than the room).
 */
export declare const zoomPlan: (box: Box, at: {
    scrollX: number;
    scrollY: number;
    maxScroll: number;
}, view: View, fill: number, band?: number) => ZoomPlan;
/** A camera part of the way from a to b: the shown rectangle moves and resizes linearly, so the zoom has no wobble. */
export declare const cameraBetween: (a: Camera, b: Camera, t: number, view: View) => Camera;
/** Where a layout point is seen in the picture, in window pixels. */
export declare const toWindow: (c: Camera, p: Point) => Point;
/** The layout point seen at a window point. */
export declare const toLayout: (c: Camera, p: Point) => Point;
/** The length of the pointer's arrow, in window pixels: 3.4% of the window's shorter side, as large in any size. */
export declare const pointerSize: (view: View) => number;
/** The width of a highlight's line, in window pixels. */
export declare const lineWidth: (view: View) => number;
/** Where a pointer that has never been shown starts: just outside the lower right of the picture. */
export declare const pointerStart: (c: Camera, view: View) => Point;
/**
 * The pointer's position at progress t of a move from a to b: a slightly curved path (the control point a seventh of
 * the distance to the side, bowing upwards, as a hand moves a mouse), eased.
 */
export declare const pointerAt: (a: Point, b: Point, t: number, kind?: Ease) => Point;
/** The press of a click at frame f of DEFAULTS.pressFrames: how far the pointer dips (0..1) and the ring (radius as a share of the pointer's size, opacity). */
export declare const pressAt: (f: number) => {
    dip: number;
    ring: number;
    opacity: number;
};
/** The font size, in output pixels, that half of the visible characters are at or above, and the smallest. */
export declare const textSizes: (counts: ReadonlyMap<number, number>) => {
    smallestPx: number;
    medianPx: number;
} | null;
/** A --zoom that brings the median text to about 2.5% of the picture's height, in quarter steps, at most MAX_ZOOM. */
export declare const zoomForText: (medianPx: number, outputHeight: number, current?: number) => number;
