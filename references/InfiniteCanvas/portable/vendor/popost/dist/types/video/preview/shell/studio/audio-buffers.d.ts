import { type ReadRange } from './mp4-sound';
/** The largest file fetched whole for decoding: sound files, and clips the ranged readers do not apply to. */
export declare const FILE_BYTES: number;
/** Decoded sound kept at once. */
export declare const KEEP_BYTES: number;
/** Pieces downloading at once: those needed now (near 0). */
export declare const LOADS_AT_ONCE = 3;
/** Pieces downloading at once ahead of their sound, and none while one needed now is on its way: they would share its connection. */
export declare const AHEAD_AT_ONCE = 2;
/** What the player asks of a file. part: the seconds of it whose sound is read by itself. */
export interface Piece {
    key: string;
    file: string;
    part?: {
        from: number;
        to: number;
    };
}
/** A decoded piece. offset: where the buffer starts in the file's sound; length: the length of the file's whole sound (seconds). */
export interface Decoded {
    buffer: AudioBuffer;
    offset: number;
    length: number;
}
export type BufferState = Decoded | 'loading' | 'failed';
/** The piece for some seconds of a file: a part of a file that can be read in parts, else the whole file. */
export declare const pieceOf: (file: string, from: number, to: number) => Piece;
/**
 * Reads spans of a file with ranged requests; an answer that is not the span asked for (a server without ranges) is an
 * error. A host may answer the file's address with a redirect to a link it has just made for the storage that holds
 * the file. The many small reads of one file would each wait for such a link, so the address the first read ended at
 * is kept (links) and used for the following ones, and asked for again only when it stops answering (such a link
 * lasts minutes). The reads stay out of the browser's cache: it lets one request at a time through for an address, and
 * the reads of a clip, all to one address, would go one after another.
 */
export declare const rangeReader: (file: string, links: Map<string, string>, signal?: AbortSignal) => ReadRange;
/** The bytes of a response, or undefined (and the download stopped) once they pass the limit. */
export declare const capped: (response: Response, stop: AbortController, limit: number) => Promise<ArrayBuffer | undefined>;
/**
 * context: the player's AudioContext (made on first use). held: whether the player has a voice on this piece now.
 * changed: called when a piece has finished loading or failed, so the player looks again.
 */
export declare const createBuffers: (context: () => AudioContext, held: (key: string) => boolean, changed: () => void) => {
    want: (asked: Piece, near?: number, ahead?: boolean) => string;
    stateOf: (piece: Piece) => BufferState | undefined;
    /** Stops and forgets the downloads that are not among these keys: the playhead has left them, and they would share the connection of what it needs now. */
    focus: (keys: ReadonlySet<string>) => void;
    /** Forgets everything of the files that are not among these (a failed one is tried again if it comes back). */
    keepOnly: (files: ReadonlySet<string>) => void;
    clear: () => void;
};
