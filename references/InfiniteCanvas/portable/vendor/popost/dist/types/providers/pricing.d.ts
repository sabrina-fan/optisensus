/** Public, read-only tariff queries. Never derive a current price from task charges or a fixture. */
import type { Runtime } from '../runtime';
import { PopostClient } from './api';
import { type JsonRecord } from './base';
export declare const pricingClient: (rt: Runtime, config?: string) => Promise<PopostClient>;
export declare const queryLinkPrice: (client: PopostClient) => Promise<JsonRecord>;
export interface LinkPlatform {
    readonly id: string;
    readonly name: string;
    /** false: a video post gives its cover and text only, not the video file */
    readonly video: boolean;
}
/**
 * The platforms whose links popost.ai parses now, from popost.ai itself: platforms are added and taken off there, so a
 * list kept in the Skill goes out of date. Public: works before an account is connected and never charges.
 */
export declare const queryLinkPlatforms: (client: PopostClient) => Promise<readonly LinkPlatform[]>;
