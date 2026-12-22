import type { Runtime } from '../runtime';
import { type JsonRecord } from './base';
import { PopostApiError } from './errors';
export type ImageTaskState = 'running' | 'succeeded' | 'failed';
export interface ImageTask {
    readonly id: string;
    readonly state: ImageTaskState;
    readonly model?: string;
    readonly images: readonly JsonRecord[];
    readonly chargedCredits: number | null;
    readonly failure: {
        readonly code: string;
        readonly message: string;
    } | null;
    readonly balance: number | null;
}
/** An ImageTask from an answer, or `null` when the answer is not one (an id and a known state at least). */
export declare const imageTaskOf: (data: unknown) => ImageTask | null;
/** A succeeded task as the synchronous endpoint would have answered it, for the task store. */
export declare const generationAnswer: (task: ImageTask) => JsonRecord;
/**
 * The server has no `POST /images/tasks` (it answered 404, an envelope NOT_FOUND or a page that is not one). Nothing was
 * started: a refusal before the start makes no task. A NOT_FOUND of the request itself (a reference that is gone) is
 * answered the same by the synchronous call, so falling back cannot hide it.
 */
export declare const routeMissing: (error: unknown) => boolean;
/** The one-line note of a fallback to the synchronous call. */
export declare const fallbackNote: (rt: Runtime) => void;
/** Answers of a status read that say nothing about the task: it is read again later. */
export declare const TRANSIENT_CODES: readonly string[];
export declare const isTransient: (error: unknown) => error is PopostApiError;
/** Why a task failed, in words, ending with its code (`[CONTENT_REJECTED]`). */
export declare const failureText: (failure: unknown) => string;
/** What a failed task charged: refunded (0), or still held by the platform (it refunds a failed task by itself). */
export declare const refundText: (credits: unknown) => string;
