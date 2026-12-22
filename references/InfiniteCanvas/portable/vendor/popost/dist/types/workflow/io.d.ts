import type { Runtime } from '../runtime';
export declare const fromCwd: (rt: Runtime, path: string) => string;
export declare const readUserBytes: (rt: Runtime, userPath: string) => Promise<Uint8Array>;
export declare const readUserText: (rt: Runtime, userPath: string) => Promise<string>;
/** A `SyntaxError` naming the file when it is not JSON. */
export declare const readUserJson: (rt: Runtime, userPath: string) => Promise<unknown>;
/** Python `str.splitlines()`: the same line breaks, and no empty last line. */
export declare const splitLines: (text: string) => string[];
