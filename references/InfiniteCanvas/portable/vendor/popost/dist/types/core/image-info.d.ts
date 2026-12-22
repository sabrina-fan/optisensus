/**
 * What `popost image info` tells about a picture file: format, pixel size and whether the file carries transparency, read
 * from the headers only (no decoding). Size and format of a PNG, JPEG, WebP or GIF come from `sniffImage`; this adds the
 * transparency flag of each of them and reads SVG.
 *
 * `hasAlpha` means the file has an alpha channel or a transparent colour, not that any pixel is actually transparent: an
 * RGBA PNG whose background is opaque white says `true` too, so the look of the picture is still checked on a render.
 */
import { type ImageFormat } from './image';
export type PictureFormat = ImageFormat | 'svg';
export interface PictureInfo {
    readonly format: PictureFormat;
    /** Absent for an SVG that declares neither a usable size nor a viewBox. */
    readonly width?: number;
    readonly height?: number;
    /** Not reported for SVG: a vector drawing has no pixels to be transparent. */
    readonly hasAlpha?: boolean;
}
/**
 * Format, size and transparency of the picture in `bytes`. An `ImageError` (`not a readable picture file: name`) when the
 * bytes are not a readable PNG, JPEG, WebP, GIF or SVG.
 */
export declare const describePicture: (bytes: Uint8Array, name?: string) => PictureInfo;
