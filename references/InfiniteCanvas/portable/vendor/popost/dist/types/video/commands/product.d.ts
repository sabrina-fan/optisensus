import type { Runtime } from '../../runtime';
import { type ReferenceLimits } from '../product/requests';
import { type Commands } from './shared';
/** Recognize either Popost executable form, including profile flags. Adapter arguments may also contain these words. */
export declare const builtInGenerator: (rt: Runtime) => boolean;
/** The clip lengths of a model's entry: a range ({ min, max }) or the list of lengths it makes. */
export declare const secondsOf: (v: unknown) => {
    seconds?: {
        least?: number;
        longest: number;
    };
};
/** Read the Popost model limits, or the exact-frame capability declared for an external adapter. */
export declare const referenceLimits: (rt: Runtime) => Promise<{
    limits?: ReferenceLimits;
    unread?: string;
}>;
export declare const productCommands: Commands;
