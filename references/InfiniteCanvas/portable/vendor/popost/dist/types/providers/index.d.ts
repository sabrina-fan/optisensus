/** Provider registry: popost (the popost.ai platform, paid), custom (bring your own key), manual / host (not generative). */
import type { Runtime } from '../runtime';
import type { BaseImageProvider, ProviderInit } from './base';
import { PROVIDER_NAME as CUSTOM_NAME } from './custom-http';
import { HOST_NAME, MANUAL_NAME } from './manual-host';
import { PROVIDER_NAME as POPOST_NAME } from './popost';
export { POPOST_NAME, CUSTOM_NAME, MANUAL_NAME, HOST_NAME };
export declare const OFFICIAL_PROVIDER = "popost";
export declare const availablePaidProviders: () => string[];
export declare const allProviderKinds: () => string[];
export declare const getProvider: (rt: Runtime, name: string, init?: ProviderInit) => BaseImageProvider;
