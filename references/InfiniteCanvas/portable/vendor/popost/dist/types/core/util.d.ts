import type { Runtime } from '../runtime';
export { errorText } from './error-text';
/** One JSON document on stdout, like the Python Skill's `print(json.dumps(..., ensure_ascii=False))`. */
export declare const printJson: (rt: Runtime, value: unknown, pretty?: boolean) => void;
/** `{"ok": false, "error": …}` on stdout and the exit code (2 unless given). */
export declare const fail: (rt: Runtime, error: string, code?: number, extra?: Record<string, unknown>) => number;
export declare const sha256: (data: Uint8Array | string) => string;
export declare const sha256File: (rt: Runtime, path: string) => Promise<string>;
/** Local time with its UTC offset, to the second: `2026-11-05T12:00:00+08:00` (Python `isoformat(timespec="seconds")`). */
export declare const isoNow: (rt: Runtime) => string;
/** Write through a temporary file and rename, so a reader never sees half a file. */
export declare const writeAtomic: (rt: Runtime, path: string, data: Uint8Array | string) => Promise<void>;
export declare const readJson: <T = unknown>(rt: Runtime, path: string) => Promise<T>;
export declare const writeJson: (rt: Runtime, path: string, value: unknown) => Promise<void>;
export declare const isFile: (rt: Runtime, path: string) => Promise<boolean>;
export declare const isDir: (rt: Runtime, path: string) => Promise<boolean>;
/**
 * Every file under `dir` (absolute paths); empty when `dir` does not exist. The order is Python's
 * `sorted(Path.rglob('*'))`: path component by component, so `a/b` comes before `a-b` (a plain string sort would not
 * do that). The render fingerprint hashes files in this order.
 */
export declare const walkFiles: (rt: Runtime, dir: string) => Promise<string[]>;
/** POSIX relative path from `root` to `path` (manifests always store forward slashes). */
export declare const relPosix: (rt: Runtime, root: string, path: string) => string;
/** True when `path` is `root` or inside it, after resolving `..`. */
export declare const isInside: (rt: Runtime, root: string, path: string) => boolean;
/** Python `html.escape(text, quote=True)`. */
export declare const escapeHtml: (text: string) => string;
