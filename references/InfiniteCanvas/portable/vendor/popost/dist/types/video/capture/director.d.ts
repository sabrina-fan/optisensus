/**
 * Plays the steps of a capture plan that direct the viewer's eye: zoom, highlight, clear, point, pointer, type, and
 * hover and click, which move a shown pointer first. Each recorded frame is drawn by the stage (stage.ts) and taken
 * through the camera.
 *
 * The zoom is the camera of the screenshot, not a change to the page: Chrome draws the camera's rectangle of the
 * window anew at the larger scale (crisp text, not enlarged pixels). Transforming the document element instead would
 * make it the containing block of every fixed element, so a fixed header or a chat bubble would scroll away with the
 * page or stretch to its height, and the page's scripts would read zoomed positions. With the camera, the page lays out
 * and scrolls as it always does: fixed and sticky elements stay where they are in the window and are enlarged with
 * it, a scroll step while zoomed keeps the zoom, and clicks land where the page's elements are.
 *
 * State that the page could lose lives here, not in the page: when the page becomes a new document (a click that
 * navigates), the stage is installed again, the pointer is put back where it was, the highlight follows its selector
 * onto the new page if it is there, and the zoom goes back to the whole page (with a note).
 */
import type { Page } from 'playwright-core';
import { type OverlayFact } from './stage';
import { type Camera, type DirectStep, type View } from './steps';
export interface DirectorOptions {
    /** The window in CSS pixels. */
    view: View;
    /** Picture pixels per CSS pixel: the scale times the zoom. */
    pixels: number;
    /** The --zoom the page is laid out with, for the advice on small text. */
    zoom: number;
    /** Height of the picture in pixels. */
    outputHeight: number;
    /** CSS added again to a new document: what --hide removes, no smooth scrolling. */
    css: string;
    /** Rewind the CSS animations of a new document, as the first one was. */
    replay: boolean;
    /** Stops the page's clock again after it ran in real time. */
    pauseSoon: () => Promise<void>;
    /** Where to write what the plan asked for and the page could not give. */
    notes: string[];
    /** The top of the caption band in window pixels: a zoom ends with its element above it, a highlight under it is noted. */
    band?: number;
}
export type PlayedStep = DirectStep | {
    hover: string;
} | {
    click: string;
};
export interface Director {
    /** Draws the stage for this frame and takes the picture through the camera. */
    shot(): Promise<Uint8Array>;
    /** Marks the start of a step: its first frame is read for text sizes and covering elements. */
    begin(index: number): void;
    /** The frames of a directing step, hover or click; frame() advances the page's clock by one frame and takes the shot. */
    play(index: number, step: PlayedStep, frame: () => Promise<Uint8Array>): AsyncGenerator<Uint8Array>;
    /** Text sizes over the recording; adds the notes about small text and about what covered the window. */
    finish(): {
        text: {
            smallestPx: number;
            medianPx: number;
        } | null;
    };
}
/** Where a box (layout pixels) is seen in the picture, in words: "top", "lower middle", "upper right". */
export declare const placeOf: (b: readonly [number, number, number, number], c: Camera, view: View) => string;
/** How often an element was seen in the frames read: "in every frame", "in 40% of the frames". */
export declare const shareOf: (seen: number, samples: number) => string;
/** The note about one element that covered part of the window (share: how often, or nothing for a still). */
export declare const overlayNote: (o: Omit<OverlayFact, "key">, place: string, share: string) => string;
/** The note when the median text is under 2% of the picture's height, with the --zoom that would make it readable. */
export declare const smallTextNote: (text: {
    medianPx: number;
} | null, outputHeight: number, zoom: number) => string[];
export declare const openDirector: (page: Page, o: DirectorOptions) => Promise<Director>;
