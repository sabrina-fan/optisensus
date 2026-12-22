/** The middle step of a shot (levels at the thumbnail size, about 128 x 72) from which it moves. */
export declare const MOVING_STEP = 0.4;
/** A frame whose step is below this share of the steps around it repeats the frame before. */
export declare const REPEAT_SHARE = 0.3;
/** The repeats of the frames lo .. hi of a video (gray thumbnails, every frame), or undefined when there is no even pattern. */
export declare const repeatsIn: (gray: readonly Uint8Array[], fps: number, lo: number, hi: number) => {
    every: number;
    frames: number;
    perSecond: number;
} | undefined;
