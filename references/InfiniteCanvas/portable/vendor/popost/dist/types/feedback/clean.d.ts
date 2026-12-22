/**
 * What a problem report (`popost feedback`) removes before anything leaves the machine, the same in the dry run and the
 * upload, so the counts the dry run shows are the counts of what is sent:
 *
 * - pictures and other binary data: a `data:` URL, or a string of only base64 characters longer than 1 KB, becomes
 *   `[omitted: <mime or 'binary'> <N> KB]` (counted in `omittedImages`);
 * - secrets: known token shapes (popost keys and device tokens, `sk-…`, AWS, GitHub, Slack, `Bearer …`, JWTs, PEM private
 *   keys), the signature and token parameters of signed URLs, values under a secret's name (isSecretName: a word of the
 *   name is secret, token, password, passwd, pwd, credential(s) or apikey, or `key` after api, access, secret, private,
 *   client, auth, signing, encryption, master, service or account) when the value is quoted (`"name": "value"`) or the
 *   name is a variable's (`NAME=value`), a credential pasted in prose or chat (`secret：…`, `密钥: …`, PROSE_CREDENTIAL;
 *   a full-width `：` or `＝` also separates a name from its value), and the exact values of such variables of this process's
 *   environment (counted in `redactions`). A bare `key` (a map key, a storage key) and code (`token: params.token`) are left alone, so the
 *   source an agent read stays readable;
 * - the user's home directory, written as `~`.
 *
 * It is a best effort over text the user agreed to send, not a guarantee: the dry run shows the user what goes.
 */
import type { Runtime } from '../runtime';
export declare const REDACTED = "[redacted]";
/** A string longer than this that is only base64 characters is binary data, not text. */
export declare const BINARY_MIN_CHARS = 1024;
export interface CleanStats {
    redactions: number;
    omittedImages: number;
}
export interface Cleaner {
    readonly stats: CleanStats;
    /** One string: pictures out, secrets out, home as `~`. */
    readonly text: (value: string) => string;
    /** A parsed JSON value, every string and every value under a secret's name cleaned. */
    readonly json: (value: unknown) => unknown;
}
export declare const isSecretName: (name: string) => boolean;
/** The values of this process's variables named like secrets, longest first (a key inside a longer value goes with it). */
export declare const environmentSecrets: (env: Runtime["env"]) => string[];
export declare const createCleaner: (options?: {
    readonly homeDir?: string;
    readonly secrets?: readonly string[];
}) => Cleaner;
/** A JSONL text cleaned line by line: a line that parses is cleaned as JSON and written back compact; any other stays text. */
export declare const cleanJsonl: (cleaner: Cleaner, raw: string) => {
    text: string;
    lines: number;
};
