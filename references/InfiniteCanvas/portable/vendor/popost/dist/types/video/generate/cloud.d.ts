import { type PopostClient } from '../../providers/api';
import { type JsonRecord } from '../../providers/base';
import type { Runtime } from '../../runtime';
import { type ClipGate, type UnplannedClip } from './approved';
import { type GenerateKind, type GenerateRequest, type PriceToConfirm } from './index';
import { type Failure } from './failure';
import { type FittedPicture } from './picture-fit';
/**
 * A failure of the generator, with the exit code it ends with (1: refused or failed; 2: the request or the setup needs
 * fixing). failure: what the platform said of a request that failed for good, printed for materials (failure.ts).
 */
export declare class GenerateError extends Error {
    readonly exitCode: number;
    readonly failure?: Failure | undefined;
    name: string;
    constructor(message: string, exitCode?: number, failure?: Failure | undefined);
}
export interface CloudSettings {
    readonly videoModel?: string;
    readonly resolution?: string;
    readonly imageModel?: string;
    /** --confirm --max-credits N, else POPOST_GEN_MAX_CREDITS: the most this call may cost without asking. */
    readonly maxCredits?: number;
    /** POPOST_GEN_WAIT_MIN: how long a clip is waited for. */
    readonly waitMinutes: number;
    /** --no-wait or POPOST_GEN_NO_WAIT=1: a clip or picture that is not done once it is sent is reported as pending (StillMaking). */
    readonly noWait?: boolean;
    /** --yes: the user has agreed to the price. */
    readonly yes: boolean;
    /** Where the agreement of the clip is looked for (approved.ts); project undefined: the folders above the output file. */
    readonly gate: Omit<ClipGate, 'project'> & {
        readonly project?: string;
    };
    /** POPOST_GEN_WHAT: the clip in its request's own words (materials), for the agreed list; else the prompt as sent. */
    readonly what?: string;
}
/** What the command line adds to the environment: --confirm --max-credits N, --yes, --approve-unplanned, --project. */
export interface CloudFlags {
    readonly yes: boolean;
    readonly noWait?: boolean;
    readonly maxCredits?: number;
    readonly approve?: readonly string[];
    readonly project?: string;
}
export declare const RETRY_HINT = "Run the same command again: it sends the same idempotency key, so it is never paid twice.";
/**
 * The settings of the environment and the command line; the request has no say in them. materials passes its part
 * through the environment: POPOST_GEN_MAX_CREDITS (what is left of its budget), POPOST_GEN_PROJECT, POPOST_GEN_FILE
 * and POPOST_GEN_REQUEST (the clip in the project and the hash of its request as written), POPOST_GEN_WHAT (the clip
 * in its request's own words, without the sentences materials adds), POPOST_GEN_APPROVE.
 */
export declare const cloudSettings: (rt: Runtime, flags: CloudFlags) => CloudSettings;
/**
 * Goes on only with the user's agreement to the price: within the budget of the call when one is set (--max-credits,
 * POPOST_GEN_MAX_CREDITS; --yes never passes it), else with --yes. A balance that cannot pay is said first: there is
 * nothing to agree to then. An unplanned clip is asked about next, whatever the budget.
 */
export declare const agreeToPrice: (s: CloudSettings, price: PriceToConfirm, unplanned?: UnplannedClip) => void;
/** The idempotency key of a request: what it asks for, with its references by content. The same request, the same key. */
export declare const requestKey: (kind: GenerateKind, fields: JsonRecord) => string;
export type MediaKind = 'image' | 'video' | 'audio';
/** The type of a reference file by its first bytes (the extension is not trusted); null when the platform does not take it. */
export declare const mediaType: (kind: MediaKind, head: Uint8Array) => string | null;
/**
 * What a made clip says: what it cost, what this call charged (0 when it was paid before), its request key, and the
 * pictures that were fitted to the model before they were sent (picture-fit.ts).
 */
export interface MadeClip {
    credits?: number;
    chargedCredits: number;
    key: string;
    task: string;
    fitted?: FittedPicture[];
}
/** Makes the clip a request asks for at out, on popost.ai; resolves with the credits it cost and was charged now. */
export declare const makeClip: (rt: Runtime, client: PopostClient, s: CloudSettings, request: GenerateRequest, out: string) => Promise<MadeClip>;
/**
 * What a clip would cost, and nothing else: its references are uploaded as for any quote (free), the request is priced
 * (POST /videos/quote), no task is looked up, made or waited for, and nothing is charged whatever the settings say.
 */
export declare const priceClip: (rt: Runtime, client: PopostClient, s: CloudSettings, request: GenerateRequest) => Promise<PriceToConfirm>;
/**
 * GET /videos/models ({ models, default }): the models a clip can be made with, the platform's default marked
 * "default": true in the list (the one used while POPOST_VIDEO_MODEL is unset, which it stays unless the user names
 * another model).
 */
export declare const listModels: (client: PopostClient) => Promise<JsonRecord>;
