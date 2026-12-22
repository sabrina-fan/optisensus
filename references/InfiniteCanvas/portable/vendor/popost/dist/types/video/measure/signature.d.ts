/**
 * The picture signature: 16 x 16 gray thumbnails every 'every' frames, at most 240 of them, row by row, one byte
 * per pixel, base64. Enough to compare the pictures of two videos at the same times without decoding them again.
 */
import type { Measure } from '../types';
export declare const SIGNATURE_SIZE = 16;
export declare const MAX_SAMPLES = 240;
export declare const measureSignature: (gray: readonly Uint8Array[], w: number, h: number) => Measure["signature"];
/** The thumbnails of a signature as one Uint8Array each. */
export declare const signatureFrames: (s: Measure["signature"]) => Uint8Array[];
