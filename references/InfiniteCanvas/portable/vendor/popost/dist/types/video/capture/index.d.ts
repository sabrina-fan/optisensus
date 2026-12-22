import type { Runtime } from '../../runtime';
import type { Ease } from '../types';
import { type OverlayFact, type TargetFact } from './stage';
import { CaptureError, type DirectStep } from './steps';
export { CaptureError };
export type CaptureStep = {
    hold: number;
} | {
    scroll: {
        to: number | string;
        frames: number;
        ease?: Ease;
    };
} | {
    hover: string;
} | {
    click: string;
} | {
    wait: number;
} | DirectStep;
export interface CaptureOptions {
    /** How long the rest of the page may take after its document arrived; default 30 s. */
    loadMs?: number;
    url: string;
    /** The video file to write, as the user typed it (against rt.cwd). */
    out: string;
    /** Size of the browser window in CSS pixels, and of the video (times scale). */
    width: number;
    height: number;
    fps: number;
    steps: CaptureStep[];
    /** Pixels per CSS pixel: 2 records a 1280x720 window as 2560x1440. Default 1. */
    scale?: number;
    /** The page laid out this many times larger: 1.5 lays a 960x720 recording out in a 640x480 window, so its text is
     *  readable in the video. Plan positions are in the pixels of that smaller window. Default 1. */
    zoom?: number;
    colorScheme?: 'light' | 'dark';
    /** CSS selectors to hide before recording (cookie banners, chat bubbles). */
    hide?: string[];
    /** Real time to wait after the page has loaded, before recording. Default 1500 ms. */
    settleMs?: number;
    /** Rewind the page's CSS animations to their start when recording begins, so entrances play in the footage
     *  instead of during loading. Default true. */
    replay?: boolean;
    crf?: number;
    /** The top of the video's caption band as a fraction of the picture's height (0..1): a zoom ends with its element
     *  above it when it can, and a highlight under it is noted (director.ts). */
    captionBand?: number;
}
export interface CaptureResult {
    frames: number;
    width: number;
    height: number;
    fps: number;
    ms: number;
    pageHeight: number;
    /** What the plan asked for and the page could not give: a scroll past the end of the page, a scroll that did not move;
     *  text too small to read; elements that covered part of the window and were not hidden. */
    notes: string[];
    /** Font sizes of the text seen over the recording, in pixels of the video: the smallest, and the median by character. */
    text: {
        smallestPx: number;
        medianPx: number;
    } | null;
}
export interface LoadOptions {
    loadMs?: number;
    url: string;
    width: number;
    height: number;
    scale?: number;
    zoom?: number;
    colorScheme?: 'light' | 'dark';
    hide?: string[];
    settleMs?: number;
}
export declare const capturePage: (rt: Runtime, o: CaptureOptions) => Promise<CaptureResult>;
export interface OutlineSection {
    /** Distance of the heading from the top of the page, in CSS pixels: what a scroll step takes as "to". */
    y: number;
    tag: string;
    text: string;
    /** A selector of the heading for a plan's steps: "#id" when it has one, else one that matches it alone. */
    selector: string;
    /** [x, y, width, height] in page pixels. */
    box: [number, number, number, number];
}
/** A fixed or sticky element over part of the window: a selector --hide takes, its box in the window, its first words. */
export interface OutlineOverlay extends Omit<OverlayFact, 'key'> {
    where: string;
}
export interface PageOutline {
    title: string;
    pageHeight: number;
    width: number;
    height: number;
    sections: OutlineSection[];
    /** The most prominent elements a plan can point at (buttons, fields, cards, code, pictures, large numbers, links), top to bottom. */
    targets: TargetFact[];
    overlays: OutlineOverlay[];
    /** Font sizes of the text in the first window, in pixels of the video. */
    text: {
        smallestPx: number;
        medianPx: number;
    } | null;
    /** Every box is [x, y, width, height] in page pixels; a still at the same --size and --zoom has this many pixels per page pixel. */
    stillScale: number;
}
/**
 * The headings of a page that can be seen, top to bottom, with where they are (for scroll steps); the elements a plan
 * may zoom to, highlight or click; what covers the window; how large its text is in the video.
 */
export declare const outlinePage: (rt: Runtime, o: LoadOptions) => Promise<PageOutline>;
/** Where a still's window sits (a selector, or px from the top; default the top), or the whole page in one picture. */
export interface StillOptions extends LoadOptions {
    out: string;
    at?: string | number;
    fullPage?: boolean;
}
export interface StillResult {
    width: number;
    height: number;
    pageHeight: number;
    /** Where the top of the picture is on the page, in page pixels (0 for the whole page). */
    y: number;
    /** Pixels of the picture per page pixel (the scale times the zoom): a box from --outline at the same --size and --zoom,
     *  moved up by y and multiplied by this, is the element's place in the picture. */
    stillScale: number;
    text: {
        smallestPx: number;
        medianPx: number;
    } | null;
    overlays: OutlineOverlay[];
    notes: string[];
}
/**
 * One picture of a page instead of a video: for a scene that shows the page and moves its own camera over it. The
 * same window, zoom, scale, colour scheme and hidden elements as a recording; it reports the text sizes and what
 * covers the window the same way.
 */
export declare const stillPage: (rt: Runtime, o: StillOptions) => Promise<StillResult>;
