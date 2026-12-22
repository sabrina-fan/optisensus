import { UsageError } from './args';
import { type PendingLogin } from './device-pending';
import { type CredentialsLocation } from './credentials';
import type { Runtime } from './runtime';
export interface DeviceGrant {
    baseUrl: string;
    deviceCode: string;
    publicKey: string;
    privateKey: string;
}
export declare const deviceLocation: (rt: CredentialsLocation) => string | undefined;
export declare const parseDeviceGrant: (value: string) => DeviceGrant;
export declare class DeviceRequestError extends UsageError {
    readonly retryable: boolean;
    constructor(message: string, retryable: boolean);
}
export declare const deviceApi: <T>(fetcher: Runtime["fetch"], baseUrl: string, route: string, payload: unknown) => Promise<T>;
export declare const deviceTokenProvider: (grant: DeviceGrant, fetcher: Runtime["fetch"]) => (baseUrl: string) => Promise<string>;
/** Where one device connection is requested and kept: the site, the grant's file and the pending request beside it. */
export interface DeviceTarget {
    readonly baseUrl: string;
    /** The site's origin, e.g. `https://popost.ai`. */
    readonly origin: string;
    readonly profile: string;
    /** The saved grant; `<file>.pending` is the request waiting for the user's approval. */
    readonly file: string;
    readonly pendingFile: string;
}
export type DevicePoll = 'approved' | 'pending' | 'denied' | 'expired';
/** A failure of the account service that may pass (a dropped connection, a timeout, 429, 5xx): ask again. */
export declare const isTransientDeviceError: (error: unknown) => boolean;
/**
 * Whether and where this runtime can connect an account in the browser. Refuses a host without persistent user storage and
 * an explicit `POPOST_API_KEY` (it selects the account); nothing is sent.
 */
export declare const deviceTarget: (rt: Runtime, requestedBase?: string) => DeviceTarget;
/** The request saved by an earlier `auth login --no-wait` or editor button, or `null`; one for another site is refused. */
export declare const readDevicePending: (rt: Runtime, target: DeviceTarget) => Promise<PendingLogin | null>;
/** Resume `previous` while its code is valid; otherwise ask the site for a new code and save the request before anything shows it. */
export declare const startDevice: (rt: Runtime, target: DeviceTarget, previous: PendingLogin | null) => Promise<PendingLogin>;
/** Ask the site once what became of the request. A declined or expired request is forgotten. */
export declare const pollDevice: (rt: Runtime, target: DeviceTarget, pending: PendingLogin) => Promise<DevicePoll>;
/**
 * The approved request becomes the saved connection: its first access token is fetched and checked against `GET /me`, then
 * the grant is written and the pending request removed. Throws a non-retryable `DeviceRequestError` while the request is
 * not approved. Neither the grant nor a token is returned or printed.
 */
export declare const finishDevice: (rt: Runtime, target: DeviceTarget, pending: PendingLogin) => Promise<{
    account: string;
}>;
/** The approval page of the site; with a code, the page opens on that request (the user still has to approve it). */
export declare const deviceVerificationUrl: (target: DeviceTarget, userCode?: string) => string;
export declare const login: (rt: Runtime, requestedBase?: string, noOpen?: boolean, noWait?: boolean) => Promise<number>;
