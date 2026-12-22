export type ImageFormat = 'png' | 'jpeg' | 'webp' | 'gif';
export interface ImageInfo {
    readonly format: ImageFormat;
    readonly width: number;
    readonly height: number;
    readonly mime: string;
}
export declare class ImageError extends Error {
    name: string;
}
/** The message for bytes that are not a picture popost can read (or are a damaged one); `name` is the path the user typed. */
export declare const notPictureText: (name?: string) => string;
export declare const u32be: (b: Uint8Array, o: number) => number;
export declare const ascii: (b: Uint8Array, o: number, n: number) => string;
/**
 * Format and size of an image, or an `ImageError` when the bytes are not a readable PNG, JPEG, WebP or GIF. `name` (the
 * path the user typed) is named in the message: `not a readable picture file: x.png`.
 */
export declare const sniffImage: (bytes: Uint8Array, name?: string) => ImageInfo;
export declare const isImage: (bytes: Uint8Array) => boolean;
