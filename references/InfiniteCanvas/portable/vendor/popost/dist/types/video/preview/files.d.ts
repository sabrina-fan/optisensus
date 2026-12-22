/**
 * Serving files read-only: the project's pictures under /project/ and the reference video, with HTTP Range support
 * so that a video element can seek. A path that resolves outside its root is refused. Files are read whole from
 * rt.fs and a range is cut out of them: the files a preview serves are pictures and short clips.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Runtime } from '../../runtime';
export declare const contentType: (file: string) => string;
/**
 * The absolute path of rel inside root, or undefined when it lies outside (by "..", an absolute path, or a symbolic
 * link that points out of root; a file system without realpath has no links). A file that does not exist is returned
 * as is; the caller answers 404.
 */
export declare const resolveInside: (rt: Runtime, root: string, rel: string) => Promise<string | undefined>;
export type ByteRange = {
    start: number;
    end: number;
} | 'unsatisfiable' | undefined;
/**
 * One range of a "Range: bytes=..." header for a file of size bytes; end is inclusive. undefined: no header, another
 * unit, or several ranges (the whole file is sent then, which every client accepts).
 */
export declare const parseRange: (header: string | undefined, size: number) => ByteRange;
/** Sends a file (GET or HEAD), honouring a single byte range. Answers 404 when it is not a readable file. */
export declare const sendFile: (rt: Runtime, req: IncomingMessage, res: ServerResponse, file: string) => Promise<void>;
