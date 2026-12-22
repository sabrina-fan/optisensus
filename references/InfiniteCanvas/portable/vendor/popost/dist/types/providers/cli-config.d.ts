import type { Runtime } from '../runtime';
import { type BaseImageProvider, type JsonRecord, type Ref } from './base';
import { Decimal } from './decimal';
/** The platform-credit hard cap of one request; private config can only lower it. */
export declare const MAX_CREDITS_PER_REQUEST: Decimal;
/** Options every subcommand accepts (the `common` parent parser of provider_cli.py). */
export interface Globals {
    mock: boolean;
    dryRun: boolean;
    mockDir?: string;
    quoteDir?: string;
    ledger?: string;
    taskDir?: string;
    acceptUnknownCost: boolean;
}
export interface Ctx {
    rt: Runtime;
    cfg: JsonRecord;
    g: Globals;
}
export declare const loadConfig: (rt: Runtime, path?: string) => Promise<JsonRecord>;
export declare const providerConfig: (cfg: JsonRecord, name: string) => JsonRecord;
export declare const normalizePrompt: (text: string | null | undefined) => string;
export interface PricingSnapshot {
    unitCredits: string | null;
    label: string | null | undefined;
    billingUnit: string;
    priceFetchedAt: string;
    priceSource: string;
    pricingVersion: unknown;
    endpointBinding: string;
}
export interface QuotePayload {
    provider: string;
    model: string;
    prompt: string;
    aspect: string;
    count: number;
    refs: Ref[];
    pricingSnapshot: PricingSnapshot;
}
/** The request as the quote saw it; any change of what will be bought changes this hash. */
export declare const requestHash: (payload: QuotePayload) => string;
/** Detects a quote file edited after it was written. */
export declare const recordIntegrityHash: (record: JsonRecord) => string;
/** Endpoint / account identity as a hash: no secret value is ever stored. */
export declare const endpointBinding: (rt: Runtime, name: string, pcfg: JsonRecord) => string;
/** A unit price as a decimal: refuses booleans, missing, NaN/Inf, negative; zero only when explicitly declared free. */
export declare const parseCredits: (value: unknown, allowFree?: boolean) => Decimal;
/** Platform channel: `min(200, maxCreditsPerRequest)`; BYOK: `maxAmountPerRequest` (may be none). */
export declare const creditCap: (cfg: JsonRecord, name: string, pcfg: JsonRecord) => Decimal | null;
export declare const quoteDirOf: (ctx: Ctx) => string;
/** Local task records of the synchronous channel: `--task-dir` > `POPOST_TASK_DIR` > `tasks/` beside the quote directory. */
export declare const taskDirFor: (ctx: Ctx) => string;
export declare const resolveOutDir: (ctx: Ctx, outDir: string) => string;
export declare const ledgerPathOf: (ctx: Ctx) => string;
export declare const makeProvider: (ctx: Ctx, name: string) => BaseImageProvider;
