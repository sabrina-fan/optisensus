/**
 * Checks an encoded file against what was rendered: frame count, size and frame rate.
 */
import type { Runtime } from '../../runtime';
export interface Expected {
    frames: number;
    width: number;
    height: number;
    fps: number;
}
/**
 * Exact number of video packets (one per frame for H.264), read without decoding. Used when probe() reports 0:
 * the ffmpeg 7.0 build on the development machine prints no "frame=" count for a stream copy, which probe() parses.
 */
export declare const countPackets: (rt: Runtime, file: string) => Promise<number>;
export declare const verifyVideo: (rt: Runtime, file: string, want: Expected) => Promise<void>;
