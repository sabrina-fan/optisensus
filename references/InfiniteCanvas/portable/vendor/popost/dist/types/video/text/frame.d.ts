export type Rgb = [number, number, number];
export type Lab = [number, number, number];
export type Channel = 0 | 1 | 2;
export declare const CHANNELS: readonly Channel[];
export interface Rect {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
export interface Frame {
    w: number;
    h: number;
    rgb: Uint8Array;
    lab: Float32Array;
}
/** A colour seen in a frame: its Lab for distances, its sRGB to report. */
export interface Seen {
    lab: Lab;
    rgb: Rgb;
}
export declare const median: (xs: number[]) => number;
export declare const r2: (v: number) => number;
export declare const clamp: (v: number, lo: number, hi: number) => number;
export declare const labOf: (f: Frame, i: number) => Lab;
export declare const rgbOf: (f: Frame, i: number) => Rgb;
export declare const seenAt: (f: Frame, i: number) => Seen;
export declare const inside: (f: Frame, x: number, y: number) => boolean;
export declare const grow: (r: Rect, d: number) => Rect;
/** Pixel indexes in outer and not in inner, inside the frame. */
export declare const ring: (f: Frame, inner: Rect, outer: Rect) => number[];
export declare const area: (f: Frame, r: Rect) => number[];
/** The per-channel median colour of some pixels. */
export declare const medianRgb: (f: Frame, idx: number[]) => Rgb;
export declare const spreadOf: (f: Frame, idx: number[], lab: Lab) => number;
export declare const labMedian: (xs: Lab[]) => Lab;
export declare const rgbMedian: (xs: Rgb[]) => Rgb;
/** Share of the colours within ΔE 15 of their median: 1 when they are one colour. Fewer than `least` is 0: too few to tell. */
export declare const consistency: (xs: Seen[], least?: number) => number;
/** The colour of the seen colours near their median, in sRGB. */
export declare const colourOf: (xs: Seen[]) => string;
