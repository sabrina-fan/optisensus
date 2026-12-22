/**
 * Python-compatible renderings of JSON values. The Skill hashes some of them (the series plan digest) and prints others
 * inside generated prompts and error messages, so the text has to match what the Python Skill produced: projects made
 * by it keep their stored digests, and agents keep seeing the same messages.
 */
export type JsonObject = Record<string, unknown>;
export declare const isObject: (value: unknown) => value is JsonObject;
/** Python truthiness of a JSON value: null, false, 0, "", [] and {} are falsy. */
export declare const truthy: (value: unknown) => boolean;
/** Order of Python `str` comparison (by code point; JS compares UTF-16 units). */
export declare const compareCodePoints: (a: string, b: string) => number;
/** `json.dumps(value, ensure_ascii=False[, sort_keys=True])` with Python's default `", "` and `": "` separators. */
export declare const pyJson: (value: unknown, sortKeys?: boolean) => string;
/** Python `repr()` of a JSON value, as `%r` puts it into messages. */
export declare const pyRepr: (value: unknown) => string;
/** Python `str()` of a JSON value, as `%s` and f-strings put it into text. */
export declare const pyStr: (value: unknown) => string;
/** Structural equality of two JSON values (object key order does not matter, as for Python dicts). */
export declare const deepEqual: (a: unknown, b: unknown) => boolean;
/** `urllib.parse.unquote`: percent-decode as UTF-8, leaving malformed escapes as they are. */
export declare const pyUnquote: (text: string) => string;
