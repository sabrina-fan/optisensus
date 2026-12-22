/** Error types of the image providers and their CLI (ports of providers/base.py, popost_api.py and provider_cli.py). */
/** A provider's business or local error: bad arguments, a refusal, a missing environment. Never an unknown spend. */
export declare class ImageProviderError extends Error {
    name: string;
}
/**
 * The POST went out but its outcome is unknown (timeout, no response, an unparsable body, no task id). The caller must
 * write `ledger = ambiguous` and stop: the same POST is never retried automatically, except by the video engine on an
 * endpoint that is idempotent on the key the request carries (video/submit-retry.ts).
 */
export declare class AmbiguousSubmitError extends ImageProviderError {
    name: string;
}
/** The request exceeds what the chosen model or channel declares (aspect, count, reference images); nothing was sent. */
export declare class CapabilityError extends ImageProviderError {
    name: string;
}
/** The platform refused explicitly, or the local configuration or environment is wrong. Nothing was charged. */
export declare class PopostApiError extends ImageProviderError {
    name: string;
    readonly code: string | undefined;
    readonly status: number | undefined;
    readonly details: Record<string, unknown>;
    constructor(message: string, options?: {
        code?: string;
        status?: number;
        details?: unknown;
    });
}
export declare class LedgerError extends Error {
    name: string;
}
/** A refusal of the `provider cli` commands: `code` is the process exit code (1 refused, 2 usage/environment, 3 unconfirmed). */
export declare class CliReject extends Error {
    readonly code: number;
    /** Fields the refusal carries next to `error`, e.g. the price and balance of a quote the balance does not cover. */
    readonly details: Readonly<Record<string, unknown>>;
    name: string;
    constructor(code: number, message: string, 
    /** Fields the refusal carries next to `error`, e.g. the price and balance of a quote the balance does not cover. */
    details?: Readonly<Record<string, unknown>>);
}
/** Local environment or configuration problems (no request was made): exit 2 instead of 1. */
export declare const LOCAL_ERROR_CODES: readonly string[];
export declare const exitCodeOf: (error: ImageProviderError) => number;
