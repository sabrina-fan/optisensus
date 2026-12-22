/** The stream of screenshots a render pipes into ffmpeg (render/index.ts, render/chunked.ts). */
import type { ImageFormat, Session } from './session';
export declare const JPEG_QUALITY = 92;
/**
 * The screenshots of frames from .. to-1, in order. Frame n is drawn by page (n - from) modulo the page count, and
 * every page is asked a few frames ahead, so the pages draw side by side while the frames leave in order. A failure
 * ends the stream (so ffmpeg sees its input end) and is kept in box.
 */
export declare function screenshots(sessions: Session[], from: number, to: number, image: ImageFormat, box: {
    error?: unknown;
}, onProgress?: (f: number, t: number) => void): AsyncGenerator<Buffer>;
