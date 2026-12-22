import type { Runtime } from '../runtime';
import type { CloudLang, CloudMode } from './service';
export type EntitlementState = 'unknown' | 'free' | 'paid';
export interface Entitlement {
    readonly ok: true;
    readonly state: EntitlementState;
    /** An account is connected (an API key or a device connection), whatever its plan. */
    readonly connected: boolean;
    /** `state === 'paid'`; the field older editors read. */
    readonly premium: boolean;
    /** The plan was read from the platform (false while unknown); the field older Studio shells read. */
    readonly verified: boolean;
    readonly tier?: string;
    /** The pricing page of the configured site, in the editor's language. */
    readonly pricingUrl: string;
    /** This process can open a page in the system browser (`POST /api/open-pricing`, `start` with `open`). */
    readonly canOpenExternal: boolean;
    /** Not connected: the account can be connected from the editor (cloud save is not off). */
    readonly canConnect: boolean;
}
export interface Opened {
    /** The system browser was launched; false leaves the editor to show the address. */
    readonly opened: boolean;
    readonly url: string;
}
/** How long a plan read from the platform is trusted without being asked for. */
export declare const ENTITLEMENT_TTL_MS = 180000;
/** A fresh read is not repeated sooner than this (several windows and a poll may ask at once). */
export declare const ENTITLEMENT_FRESH_MS = 2000;
export declare const entitlementLang: (value: unknown) => CloudLang;
/** The plan of a `GET /me` answer: its tier, and whether it includes the paid export options. */
export declare const planOf: (me: unknown) => {
    tier?: string;
    premium: boolean;
} | null;
export declare class ExportEntitlement {
    private readonly rt;
    /** The cloud mode of the service: connecting from the editor needs cloud save to be on. */
    private readonly cloudMode;
    private known;
    private reading;
    constructor(rt: Runtime, 
    /** The cloud mode of the service: connecting from the editor needs cloud save to be on. */
    cloudMode?: () => CloudMode);
    private get runtime();
    private client;
    pricingUrl(lang: CloudLang): string;
    private read;
    /** The current entitlement; `fresh` asks the platform again instead of trusting an answer of the last minutes. */
    status(lang: CloudLang, fresh?: boolean): Promise<Entitlement>;
    /** Open the pricing page in the system browser. The address is this service's own; the caller chooses the language only. */
    openPricing(lang: CloudLang): Promise<Opened>;
}
/** Launch the system browser when the runtime can; never throws. */
export declare const openInSystemBrowser: (rt: Runtime, url: string) => Promise<boolean>;
