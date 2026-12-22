/** An operating-system error of a file operation (`ENOENT`, `EISDIR`, …). */
export declare const isSystemError: (error: unknown) => error is Error & {
    code: string;
};
/** What a file-system error code means for `path`; `undefined` for codes without a plain wording. */
export declare const fileErrorText: (code: string, path: string) => string | undefined;
/**
 * A value as a message quotes it: `'text'` for a string, the JSON of a number, list or object, and "nothing" for a
 * missing one (never Python's `None` / `True`).
 */
export declare const quoted: (value: unknown) => string;
/** A value in running text: a string as it is, anything else as `quoted` shows it. */
export declare const plain: (value: unknown) => string;
/** A host that restricts the network (the popost.ai web agent's sandbox) refuses a URL with a `BlockedFetchError`. */
export declare const isHostBlocked: (error: unknown) => boolean;
export declare const isTimeout: (error: unknown) => boolean;
/**
 * Why a request to `url` failed, as a short phrase that names the host: "the DNS lookup for x failed",
 * "x refused the connection", "x did not answer in time", … Never the `TypeError: fetch failed` wrapper.
 */
export declare const networkReason: (error: unknown, url?: string) => string;
/**
 * What a caught error prints in `{"ok": false, "error": …}`: the message alone (the class name stays on `error.name`),
 * file-system errors as "file not found: <path>", a failed request as the host and why it could not be reached.
 */
export declare const errorText: (error: unknown) => string;
