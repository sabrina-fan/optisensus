import { isHostBlocked, isTimeout } from '../core/error-text';
import { BASE_URL_ENV } from '../credentials';
import type { Runtime } from '../runtime';
export { DEFAULT_KEY_ENV } from './api-errors';
export declare const DEFAULT_BASE_URL = "https://popost.ai/api/open/v1";
export { BASE_URL_ENV };
export declare const CLIENT_NAME = "skill";
export declare const MAX_UPLOAD_BYTES: number;
export declare const MAX_RESPONSE_BYTES: number;
export declare const MAX_DOWNLOAD_BYTES: number;
export declare const UPLOAD_PURPOSES: readonly ["inspiration", "material", "reference"];
export declare const EXTENSIONS: Record<string, string>;
export declare const userAgent: () => string;
/** The image type the platform accepts, by file header (the extension is never trusted); `null` when unknown. */
export declare const sniffImageMime: (head: Uint8Array) => string | null;
/** https for real services; http only for loopback. */
export declare const checkUrl: (url: string, what: string) => string;
/** The failure of `readCapped` for a body over its limit (any other failure of it is the network's). */
export declare const isTooLarge: (error: unknown) => boolean;
/** Reads a body but stops (and cancels the stream) once it exceeds `limit` bytes. */
export declare const readCapped: (response: Response, limit: number) => Promise<Uint8Array>;
/** Refused connections, unresolvable hosts and certificate failures: the request never reached the server. */
export declare const isNotDelivered: (error: unknown) => boolean;
/**
 * A host that restricts the network (the popost.ai web agent's sandbox) refuses a URL before anything is sent; its error
 * is named `BlockedFetchError`. Nothing reached any server, so such a failure is never "outcome unknown".
 */
export { isHostBlocked, isTimeout };
export declare const keyEnvName: (name: string | undefined) => string;
export interface RequestOptions {
    body?: unknown;
    query?: Record<string, string>;
    timeoutSec?: number;
    ambiguous?: boolean;
    hint?: string;
    /** A public endpoint: sent without a credential, so it works before an account is connected. */
    anonymous?: boolean;
}
/** The popost.ai OpenAPI client. Construction does not touch the network or read the key. */
export declare class PopostClient {
    private readonly rt;
    readonly baseUrl: string;
    readonly keyEnv: string;
    readonly timeoutSec: number;
    lastMeta: unknown;
    /** An explicit credential (the access token of a device connection being verified) used instead of the environment key. */
    private readonly bearer;
    constructor(rt: Runtime, options?: {
        baseUrl?: string | null;
        keyEnv?: string | null;
        timeoutSec?: number;
        bearer?: string | null;
    });
    hasKey: () => boolean;
    private key;
    /** Where the user creates a key: on the origin of this client's API. */
    keyPage: () => string;
    private redact;
    url(path: string, query?: Record<string, string>): string;
    headers(withBody: boolean): Record<string, string>;
    /** Dry-run plan: nothing is sent, the key is not read, Authorization shows the variable name only. */
    describeRequest(method: string, path: string, body?: unknown, query?: Record<string, string>): {
        method: string;
        url: string;
        headers: Record<string, string>;
        body: {} | null;
    };
    /** Returns the envelope's `data`. See the file header for what throws `AmbiguousSubmitError`. */
    request(method: string, path: string, options?: RequestOptions): Promise<unknown>;
    /** The body of any answer; an unreadable body is an empty one for an error status and "unknown" for a success. */
    private readBody;
    /** A request that got no answer: the host and why (DNS, refused, timeout, …), never the fetch error's own text. */
    private failed;
    private uncertain;
    /** Seconds a `Retry-After` header asks for (a number of seconds or an HTTP date); undefined without one. */
    private retryAfter;
    private parse;
    private successData;
    private refusal;
    /**
     * `POST /uploads` for a ticket, then the bytes go to the returned URL as the ticket says (method, URL, headers) and
     * without Authorization or the platform headers. Returns `{uploadId, fileUrl, ...}`.
     */
    uploadBytes(raw: Uint8Array, fileName: string, mimeType: string, purpose: string): Promise<{
        uploadId: unknown;
        fileUrl: string;
        sha256: string;
        bytes: number;
        mimeType: string;
        fileName: string;
    }>;
    /**
     * PUTs bytes to an address the platform signed for one upload (the `uploadUrl` of a new voice or a transcription),
     * with only `Content-Type`: no Authorization and no platform headers. `retry` says what the user can do after a failure.
     */
    putSigned(url: string, raw: Uint8Array, contentType: string, fileName: string, retry: string): Promise<void>;
    private putBytes;
}
/** How a failed download is worded: what was fetched ("the result image"), and what the user can do next. */
export interface DownloadLabels {
    readonly what?: string;
    readonly retry?: string;
}
/** Downloads a picture the platform returned (https, no Authorization) and writes it to `dest`. */
export declare const downloadResult: (rt: Runtime, url: string, dest: string, maxBytes?: number, timeoutSec?: number, labels?: DownloadLabels) => Promise<Uint8Array>;
