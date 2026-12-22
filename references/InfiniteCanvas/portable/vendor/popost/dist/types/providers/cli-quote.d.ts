import type { Ref } from './base';
import { type JsonRecord } from './base';
import { type Ctx } from './cli-config';
import { Decimal } from './decimal';
import { PopostProvider, type PopostQuote } from './popost';
export interface QuoteArgs {
    promptFile?: string;
    prompt?: string;
    aspectRatio: string;
    model?: string;
    ref: string[];
    refUrl: string[];
    count: number;
    validSec: number;
}
export declare const readPrompt: (ctx: Ctx, a: {
    promptFile?: string;
    prompt?: string;
}) => Promise<string>;
/** Local references are bound by content (sha256), URL references by their order. */
export declare const buildRefs: (ctx: Ctx, a: {
    ref: string[];
    refUrl: string[];
}) => Promise<Ref[]>;
export interface PlatformPrice {
    quote: PopostQuote;
    unit: Decimal;
    total: Decimal;
}
/** The platform's free quote: capability problems exit 2, refusals and insufficient credits exit 1. */
export declare const serverQuote: (prov: PopostProvider, model: string | null | undefined, aspect: string, count: number, refs: Ref[], allowFree: boolean, recheck?: boolean) => Promise<PlatformPrice>;
export declare const isFree: (ctx: Ctx, pcfg: JsonRecord, row?: {
    free?: boolean;
}) => boolean;
export declare const cmdQuote: (ctx: Ctx, name: string, a: QuoteArgs) => Promise<JsonRecord>;
