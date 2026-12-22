import type { Runtime } from '../../runtime';
import { type UpscaleResolution } from '../hosted-api';
import type { PriceItem, Wallet } from '../wallet';
export declare const upscaleEnabled: (rt: Runtime) => boolean;
export declare const RESOLUTIONS: readonly UpscaleResolution[];
/** The short side of each target, in pixels. */
export declare const SHORT_SIDES: Readonly<Record<UpscaleResolution, number>>;
/** What the platform takes: an MP4 of at most 5 minutes and 500 MB. */
export declare const MAX_SECONDS = 300;
export declare const MAX_SOURCE_BYTES: number;
export declare const UNAVAILABLE = "popost.ai could not raise the resolution of this video (the service is not available now); nothing was charged. Run the same command again later, or deliver the video as it is and say so.";
export interface UpscaleOrder {
    /** The MP4 to raise, an absolute path. */
    file: string;
    to: UpscaleResolution;
    /** The MP4 to write, an absolute path. */
    out: string;
    /** Send the order and return while the result is being made (pending); the same order later picks it up. */
    noWait?: boolean;
}
/** The video cannot be raised as asked; `at` names the option to change. Nothing was sent or charged. */
export declare class UpscaleRefused extends Error {
    readonly at: '--video' | '--to';
    readonly fix: string;
    name: string;
    constructor(at: '--video' | '--to', message: string, fix: string);
}
/** The service is switched off or down (the platform's 503 on the quote): said once, nothing is asked again. */
export declare class UpscaleUnavailable extends Error {
    name: string;
    constructor();
}
export interface Source {
    bytes: Uint8Array;
    sha256: string;
    seconds: number;
    width: number;
    height: number;
}
/** The source as it is on disk, measured; UpscaleRefused when the platform would not take it for this target. */
export declare const readSource: (rt: Runtime, o: Pick<UpscaleOrder, "file" | "to">) => Promise<Source>;
/** What this order costs (a free quote), as a line of the command's price; nothing when its job was paid for already. */
export declare const upscalePrice: (rt: Runtime, o: UpscaleOrder, source: Source) => Promise<PriceItem[]>;
export interface Upscaled {
    /** The size of the file written; null while it is pending. */
    width: number | null;
    height: number | null;
    chargedCredits: number;
    /** The result was paid for by an earlier run. */
    kept?: true;
    /** noWait: the job was run (and paid for) and is still being made; job is its id on the platform. */
    pending?: true;
    job?: string;
}
/**
 * The result of this order in o.out. Paid for before: the file that is there, or the same result downloaded again, for
 * nothing. Otherwise it is quoted, held against what is left in `wallet`, uploaded, run, waited for and downloaded;
 * with o.noWait a job still being made comes back pending, and the same order later picks it up.
 */
export declare const upscale: (rt: Runtime, o: UpscaleOrder, source: Source, wallet: Wallet) => Promise<Upscaled>;
