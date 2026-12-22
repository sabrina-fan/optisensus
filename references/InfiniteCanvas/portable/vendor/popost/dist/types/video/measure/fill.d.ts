/**
 * A part of the picture that stands out whatever its pixels: a rectangle [x, y, width, height] in fractions of the
 * picture, with round corners (radius in pixels) or the ellipse inside it. The scene check gives the clips and pictures
 * a project lays over a scene: footage shades smoothly into the frame it sits in, as photographs do, and the ground
 * would grow into it.
 */
export interface Region {
    box: readonly [number, number, number, number];
    radius?: number;
    ellipse?: boolean;
}
/** Whether the point (x, y), in pixels of a picture width x height, lies in the region. */
export declare const inRegion: (r: Region, x: number, y: number, width: number, height: number) => boolean;
/**
 * Every pixel of a PNG of 8 bits per channel (grey, grey and alpha, colour, colour and alpha), row after row, channels
 * values a pixel; undefined for a PNG of another kind or for bytes that are not one. For the small pictures that are
 * read whole (the screenshots render/openings.ts compares).
 */
export declare const pngPixels: (png: Uint8Array) => {
    width: number;
    height: number;
    channels: number;
    data: Uint8Array;
} | undefined;
/**
 * The share of a PNG's picture, 0..1, that is not ground; undefined for a PNG of a kind it does not read. regions: parts
 * that count as not ground whatever their pixels.
 */
export declare const fillOfPng: (png: Uint8Array, regions?: readonly Region[]) => number | undefined;
/** The same share of a picture given as RGB bytes, row by row (a decoded frame); undefined when the bytes are too few. */
export declare const fillOfRgb: (width: number, height: number, rgb: Uint8Array) => number | undefined;
