import type { DeviceGrant } from './device-login';
import type { Runtime } from './runtime';
export interface PendingLogin extends DeviceGrant {
    userCode: string;
    expiresAt: number;
    interval: number;
    browserOpened?: boolean;
}
/** Keep interrupted browser approvals recoverable without exposing the installation signing key. */
export declare const savePrivate: (rt: Runtime, file: string, value: unknown) => Promise<void>;
export declare const readPending: (rt: Runtime, file: string) => Promise<PendingLogin | null>;
