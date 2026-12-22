import { type JsonRecord } from '../../providers/base';
import type { Runtime } from '../../runtime';
import { type CloudSettings } from './cloud';
import { type GenerateRequest, type PriceToConfirm } from './index';
/** What a made picture says: what it cost, what this call charged (0 when it was paid before) and its request key. */
export interface MadePicture {
    credits?: number;
    chargedCredits: number;
    key: string;
}
/** What a picture would cost (POST /images/quote, free): nothing is sent to a model and nothing is charged. */
export declare const pricePicture: (rt: Runtime, s: CloudSettings, config: JsonRecord, request: GenerateRequest) => Promise<PriceToConfirm>;
/** Makes the picture a request asks for at out, on popost.ai; resolves with what it cost and what this call charged. */
export declare const makePicture: (rt: Runtime, s: CloudSettings, config: JsonRecord, request: GenerateRequest, out: string) => Promise<MadePicture>;
