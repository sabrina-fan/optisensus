import type { Runtime } from '../../runtime';
/** What a model takes: width/height from minRatio to maxRatio, each side from minSide to maxSide pixels. */
export interface PictureLimits {
    readonly minRatio: number;
    readonly maxRatio: number;
    readonly minSide: number;
    readonly maxSide: number;
}
/** The limits of a model that lists none: what the models in use take (2026-12), the narrowest of them. */
export declare const DEFAULT_PICTURE_LIMITS: PictureLimits;
/** How a picture becomes one the model takes: the picture scaled to picture, centred on a canvas of canvas. */
export interface FitPlan {
    readonly from: readonly [number, number];
    readonly picture: readonly [number, number];
    readonly canvas: readonly [number, number];
}
/** What the result of a clip says of a picture that was fitted. */
export interface FittedPicture {
    readonly file: string;
    readonly was: string;
    readonly now: string;
    readonly how: string;
}
/**
 * The picture limits of a model's entry in GET /videos/models (or of the `allowed` of a refusal), each one the
 * platform does not state taken from DEFAULT_PICTURE_LIMITS. Limits that contradict each other are not used.
 */
export declare const pictureLimitsOf: (model: unknown) => PictureLimits;
/**
 * How a picture of width x height becomes one the model takes, or undefined when it takes it as it is. The canvas
 * has the nearest allowed ratio and holds the whole picture; the scale brings its shorter side up to minSide or its
 * longer side down to maxSide. Sides are whole pixels: a widened canvas is rounded up, so its ratio stays in range.
 */
export declare const fitPlan: (width: number, height: number, limits: PictureLimits) => FitPlan | undefined;
/**
 * The orientation of a JPEG from its EXIF block (1 to 8), 1 when it has none. 5 to 8 turn the picture a quarter: its
 * width and height as shown are its stored height and width (ffmpeg turns it when it decodes it).
 */
export declare const jpegOrientation: (b: Uint8Array) => number;
/** The size of a picture as it is shown (a turned JPEG's sides swapped); undefined when its header cannot be read. */
export declare const shownSize: (bytes: Uint8Array) => readonly [number, number] | undefined;
/** The limits in words. */
export declare const rangeText: (limits: PictureLimits) => string;
/** In words: what was done to a picture, for the result of the clip. */
export declare const fitText: (plan: FitPlan, limits: PictureLimits) => string;
/** The fitted pictures a generator printed (the contract of index.ts); undefined when there are none. */
export declare const fittedList: (value: unknown) => FittedPicture[] | undefined;
/** A key for what the fit makes of a picture: the same picture and plan, the same request key, whatever bytes ffmpeg writes. */
export declare const fitKey: (plan: FitPlan) => string;
/** The fitted copy of a picture: its bytes, their type and sha256. src: the user's file, which is only read. */
export interface FittedBytes {
    readonly bytes: Uint8Array;
    readonly mimeType: string;
    readonly sha256: string;
}
/**
 * Writes the fitted copy of the picture at src in a scratch directory and reads it back. The plan is made again from
 * the size ffmpeg decodes, should that differ from the header's (a turned JPEG on an ffmpeg that does not turn it).
 */
export declare const fitPicture: (rt: Runtime, src: string, mimeType: string, plan: FitPlan, limits: PictureLimits) => Promise<FittedBytes>;
