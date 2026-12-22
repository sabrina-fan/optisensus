import type { Runtime } from '../../runtime';
import type { Resolved } from '../types';
import type { ImageFormat, Session } from './session';
export declare const CHUNK_DIR = ".cache/render-chunks";
/** Bound a long single scene so a local timeline edit need not invalidate the entire video. */
export declare const MAX_CHUNK_SECONDS = 4;
/** The frames of each chunk: per segment, split every four seconds; one shorter than a second joined to the next (the last to the one before). */
export declare const chunkRanges: (r: Resolved) => [number, number][];
/** What the keys of one render share, and the hashes of the files they name, read once each. */
export interface KeyContext {
    /** The render's settings, the page code and the fonts. */
    settings: string;
    root: string;
    /** Each segment's base as the timeline has it (a scene's file, its time offset, its slots). */
    bases: string[];
    /** Each segment's scene file: a scene base's, or the overlay's of a picture or video base. */
    scenes: (string | undefined)[];
    hashes: Map<string, Promise<string>>;
    /** The files a scene can load besides its own HTML, read once when the render starts. */
    shared: string;
}
/** What every key of a render shares; call it once the pages are open, before any frame is drawn. */
export declare const keyContext: (rt: Runtime, root: string, session: Session, o: {
    image: ImageFormat;
    quality: number;
    crf: number;
}) => Promise<KeyContext>;
/**
 * The key of one frame from the page's state (Session.state). In the markup a frame of a video material is replaced by
 * its bytes, where it stands: the extraction directory changes with the clip's date, the picture does not.
 */
export declare const frameKey: (rt: Runtime, c: KeyContext, state: {
    markup: string;
    scenes: {
        segment: number;
        seconds: number;
    }[];
}) => Promise<string>;
/** The key of a chunk: the render's settings and the keys of its frames, in order. */
export declare const chunkKey: (c: KeyContext, frames: readonly string[]) => string;
/** Where the chunks of renders with these settings are kept. */
export declare const chunkDir: (rt: Runtime, c: KeyContext) => string;
