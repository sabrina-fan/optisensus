export type EditFit = 'cover' | 'contain';
export type EditFlip = 'h' | 'v';
export type EditFormat = 'png' | 'jpeg' | 'webp';
export interface EditRequest {
    /** `x,y,w,h`, each in source pixels or as a percentage of the source (`25%`). */
    readonly crop?: string;
    readonly rotate?: number;
    readonly flip?: string;
    readonly width?: number;
    readonly height?: number;
    readonly scale?: number;
    readonly fit?: string;
    /** Draw coordinate lines over the result, labelled in source pixels (a picture to look at, not an asset). */
    readonly grid?: boolean;
}
export interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
export interface EditPlan {
    /** The part of the source that is used, in source pixels. */
    readonly crop: Box;
    readonly rotate: 0 | 90 | 180 | 270;
    readonly flip: EditFlip | null;
    /** The size of the result. */
    readonly width: number;
    readonly height: number;
    /** Where the cropped, turned picture lands in the result (larger than the result when `cover` cuts the overflow). */
    readonly draw: Box;
    /** Coordinate lines to draw over the result, or `null`. */
    readonly grid: EditGrid | null;
    /** What was done, in order, for the command's output. */
    readonly steps: readonly string[];
}
export interface GridLine {
    /** Where the line is in the result, in pixels. */
    readonly at: number;
    /** The source coordinate it stands for. */
    readonly label: string;
}
export interface EditGrid {
    /** Distance between two lines, in source pixels. */
    readonly step: number;
    readonly xs: readonly GridLine[];
    readonly ys: readonly GridLine[];
}
/** A round distance (1, 2, 5 x 10^n source pixels) that puts about `GRID_LINES` lines along the longer side of the crop. */
export declare const gridStep: (crop: Box) => number;
export declare const MAX_SIDE = 8192;
export declare const MAX_PIXELS = 40000000;
/** `x,y,w,h` inside a `width` x `height` source; a percentage that rounds one pixel past the edge is pulled back in. */
export declare const parseCrop: (text: string, width: number, height: number) => Box;
/** The plan for a source of `sourceWidth` x `sourceHeight`; a `ValueError` says which option does not fit and why. */
export declare const planEdit: (sourceWidth: number, sourceHeight: number, request: EditRequest) => EditPlan;
/** The format a file name asks for, by its extension. */
export declare const formatOf: (path: string) => EditFormat;
/** The ground under the picture: none for PNG / WebP (transparency is kept), white for JPEG, or the colour that was asked for. */
export declare const backgroundOf: (format: EditFormat, asked: string | undefined) => string | null;
