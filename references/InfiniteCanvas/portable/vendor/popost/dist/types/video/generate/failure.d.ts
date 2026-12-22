/**
 * A request that failed for good, as a generator tells it (the POPOST_GEN_CMD contract, index.ts): with a non-zero exit
 * code it may print one JSON line { "error": { "code", "retryable"?, "reason"?, "refundedCredits"? } } besides its line
 * on stderr. materials reads it to give a refunded clip's credits back to the budget of the call, and to tell the agent
 * what to change before the request is sent again.
 */
/**
 * code: the platform's code (CONTENT_REJECTED, VIDEO_REQUEST_REJECTED, UPSTREAM_ERROR, ...). retryable: whether the
 * same request may pass when it is sent again. reason: what the model said was wrong. refundedCredits: what was given
 * back for it (a clip paid when it was sent, refunded when it failed). sound: a content refusal of the request's
 * reference sound (the voice sample), as refusedSound decides.
 */
export interface Failure {
    code: string;
    retryable?: boolean;
    reason?: string;
    refundedCredits?: number;
    sound?: true;
}
/** The request failed and the generator said why (Failure). Its message is the generator's own line. */
export declare class GenerationFailed extends Error {
    readonly failure: Failure;
    name: string;
    constructor(failure: Failure, message: string);
}
/** The failure a generator printed, with only the fields it is known to have; undefined when there is none. */
export declare const failureOf: (value: unknown) => Failure | undefined;
/**
 * Whether a content refusal is of the request's reference sound (the voice sample): its reason names a sound ("audit
 * block audio"), or the request had one and the reason names no other part of it (nor is there a reason at all).
 */
export declare const refusedSound: (f: Pick<Failure, "code" | "reason">, hadSound: boolean) => boolean;
/** The failure with sound set when it is a refusal of the request's reference sound. */
export declare const withSound: (f: Failure, hadSound: boolean) => Failure;
/** What a failure asks of the agent: change the request, ask the user, change the prompt, or try again later. */
export type FailureKind = 'request' | 'sound' | 'content' | 'later' | 'other';
export declare const failureKind: (f: Failure) => FailureKind;
export declare const nextAfter: (f: Failure) => string;
/**
 * The line a failed clip is told in: what failed and why (the reason as given, else the platform's message), what was
 * charged, and what to do next. o.other: the words for a code this file does not know (describeError's, ending with
 * the code); o.message: the platform's own message, said only when there is no reason.
 */
export declare const failureLine: (f: Failure, o: {
    other: string;
    message?: string;
    charged: "refunded" | "nothing";
}) => string;
/**
 * Why a material could not be made, and what to do next. A generator that said why (failure) is told by its code and
 * reason, with the credits that came back; one that only named a known code in its message is advised by that code.
 * The advice (failure.ts) never tells a request the model will never take to be sent again unchanged, and a refused
 * voice sample stops for the user. hadSound: the request had reference sounds.
 */
export declare const failedProblem: (m: {
    error?: string;
    failure?: Failure;
}, hadSound: boolean) => {
    message: string;
    fix: string;
};
