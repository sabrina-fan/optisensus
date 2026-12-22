/**
 * The consumption ledger that prevents double charging (port of providers/ledger.py): an append-only JSONL file.
 * States: `reserved` (before the POST) then `consumed` (done) or `ambiguous` (unknown). A generation sent without
 * waiting goes `reserved` -> `submitted` (the platform is making it and has charged it) and then `consumed`, or, when the
 * platform says it failed, `refunded` (its credits came back) or `failed` (the platform still holds them). A quote id that
 * has any record is refused by every later generate, except that a `submitted` one is picked up (read, never sent again);
 * the newest record of a quote id wins.
 *
 * The Python version held a POSIX file lock. The runtime has no file locks, so calls are serialized per file inside
 * this process. Two separate processes racing on the same quote are not excluded here; the official channel is still
 * safe because its idempotency key is derived from the quote, so the platform charges that generation once.
 */
import type { Runtime } from '../runtime';
import { type JsonRecord } from './base';
export type LedgerRow = JsonRecord & {
    quoteId?: string;
    state?: string;
};
export declare const latest: (rows: readonly LedgerRow[], quoteId: string) => LedgerRow | null;
/** Read-only lookup; a missing file yields `null` and is not created. */
export declare const get: (rt: Runtime, ledgerPath: string, quoteId: string) => Promise<LedgerRow | null>;
/** What the ledger knows about one submission of a quote id. */
export interface Attempt {
    /** The newest state: `reserved`, `submitted`, `consumed`, `refunded`, `failed` or `ambiguous`. */
    readonly state: string;
    /** `false`: the platform refused it explicitly (recorded `ambiguous` all the same) or refunded it. `undefined`: nobody knows. */
    readonly charged: boolean | undefined;
    /** The idempotency key the request went out with. Only the `reserved` record holds it; a settle record carries its own meta. */
    readonly idempotencyKey: string | null;
}
/** Read-only: the newest state of a quote id and the idempotency key it was reserved with; `null` when it has no record. */
export declare const attempt: (rt: Runtime, ledgerPath: string, quoteId: string) => Promise<Attempt | null>;
/** Claims the quote before the POST; refuses when the quote already has a record. */
export declare const reserve: (rt: Runtime, ledgerPath: string, quoteId: string, requestHash: string, provider: string, meta?: JsonRecord) => Promise<LedgerRow>;
export type SettledState = 'submitted' | 'consumed' | 'ambiguous' | 'refunded' | 'failed';
/** reserved -> submitted | consumed | ambiguous | refunded | failed, and submitted -> any of those but submitted (appends the record). */
export declare const settle: (rt: Runtime, ledgerPath: string, quoteId: string, state: SettledState, extra?: JsonRecord) => Promise<LedgerRow>;
