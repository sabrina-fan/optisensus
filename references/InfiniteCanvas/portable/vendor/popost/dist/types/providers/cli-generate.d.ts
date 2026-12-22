import { type JsonRecord, type Ref } from './base';
import { type Ctx, type PricingSnapshot } from './cli-config';
export interface GenerateArgs {
    quoteId: string;
    confirm: boolean;
    promptFile?: string;
    prompt?: string;
    aspectRatio?: string;
    model?: string;
    ref: string[];
    refUrl: string[];
    count?: number;
    outDir?: string;
    pollInterval?: number;
    pollTimeout?: number;
    idempotencyKey?: string;
    /** popost: send it to the task endpoint and return while it is being made (exit code 4); the same generate picks it up. */
    noWait?: boolean;
    /** Only pick up the generation this quote already sent (image jobs): never submits one. */
    pickUp?: boolean;
}
export interface QuoteRecord extends JsonRecord {
    quoteId: string;
    provider: string;
    model: string;
    prompt: string;
    aspect: string;
    count: number;
    refs: Ref[];
    requestHash: string;
    pricingSnapshot: PricingSnapshot;
    totalCredits: string | null;
    unknownCostAcknowledged?: boolean;
    expiresAt: string;
    endpointBinding: string;
    status: string;
    recordHash?: string;
}
export declare const cmdGenerate: (ctx: Ctx, a: GenerateArgs) => Promise<JsonRecord>;
