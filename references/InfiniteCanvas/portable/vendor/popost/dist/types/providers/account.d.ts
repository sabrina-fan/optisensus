import type { Runtime } from '../runtime';
/** The membership page of the site that serves this API: `https://popost.ai/api/open/v1` -> `https://popost.ai/pricing`. */
export declare const pricingUrl: (baseUrl: string) => string;
/** What a user is told when credits cannot cover an action; shared by every command that can run out. */
export declare const membershipHint: (baseUrl: string) => string;
export declare const showAccount: (rt: Runtime, call: {
    readonly config?: string;
}) => Promise<number>;
