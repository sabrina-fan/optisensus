/**
 * What a capture draws inside the page, and what it reads there. installStage runs in the page (Playwright sends the
 * function's source, so it may use nothing from outside its body) and leaves window.__popostStage behind.
 *
 * The drawing is an SVG in a closed shadow root of a manual popover: the popover sits in the top layer, above the
 * page's own elements and dialogs, and the shadow root keeps the page's CSS away from it. It ignores the pointer, so
 * clicks reach the page. Its coordinates are the window's (layout) CSS pixels. A zoom is the screenshot's camera, not
 * a change to the page (see director.ts), so everything drawn here is enlarged with the page; sizes that must stay
 * the same in the picture (line widths, the pointer) are divided by the camera's scale.
 *
 * It also reads the page: the font sizes of the text in a part of the window, the fixed and sticky elements that cover
 * it, and, for --outline, the headings and the elements a plan may point at, each with a CSS selector that matches it
 * alone (a selector without commas, so that --hide takes it as it is).
 */
import type { Camera, HighlightStyle, View } from './steps';
export type OverlayKind = 'header' | 'cookie' | 'language' | 'chat' | 'dialog' | 'bar' | 'other';
export interface OverlayFact {
    /** The same element keeps its key while the page stays. */
    key: number;
    selector: string;
    position: 'fixed' | 'sticky';
    /** [x, y, width, height] in window CSS pixels. */
    box: [number, number, number, number];
    text: string;
    kind: OverlayKind;
}
/** box: [x, y, width, height] in page pixels (CSS pixels from the top left of the page). */
export interface TargetFact {
    y: number;
    kind: string;
    selector: string;
    text: string;
    box: [number, number, number, number];
}
export interface SectionFact {
    y: number;
    tag: string;
    text: string;
    selector: string;
    box: [number, number, number, number];
}
export interface StageFrame {
    camera: Camera;
    highlight?: {
        id: number;
        style: HighlightStyle;
        color: string;
        pad: number;
        progress: number;
        opacity: number;
        line: number;
    };
    pointer?: {
        x: number;
        y: number;
        dip: number;
        size: number;
    };
    ring?: {
        x: number;
        y: number;
        radius: number;
        opacity: number;
        line: number;
    };
    /** Read the text sizes and the covering elements of what the camera shows. */
    sample: boolean;
}
export interface StageSample {
    text: [number, number][];
    overlays: OverlayFact[];
}
export interface StageOutline {
    sections: SectionFact[];
    targets: TargetFact[];
    overlays: OverlayFact[];
    text: [number, number][];
}
export interface StageApi {
    keep(id: number, el: Element): void;
    render(frame: StageFrame): StageSample | null;
    /** The layout box of a kept element, null when it is gone. */
    box(id: number): [number, number, number, number] | null;
    /** The text sizes and the covering elements of a rectangle in window (layout) pixels. */
    read(rect: {
        x: number;
        y: number;
        w: number;
        h: number;
    }): StageSample;
    outline(view: View, limit: number): StageOutline;
}
declare global {
    interface Window {
        __popostStage?: StageApi;
    }
}
/** Installs the stage once per document; css is added to the document (the rules --hide asked for, and the stage's own). */
export declare const installStage: (css: string) => void;
