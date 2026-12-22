import type { PopostClient } from '../providers/api';
import { cloudSyncOffText } from '../providers/api-errors';
/** The platform's refusal of `POST /projects/sync` while the account's switch is off; also the code of a local refusal. */
export declare const CLOUD_SYNC_OFF = "CLOUD_SYNC_OFF";
export interface CloudAccount {
    readonly userId?: string;
    /** False only when the platform says so. */
    readonly cloudSync: boolean;
}
export declare const parseAccount: (me: unknown) => CloudAccount;
export declare const readAccount: (client: PopostClient, timeoutSec?: number) => Promise<CloudAccount>;
/** Where the user turns cloud sync on or off: the Connections & API Key page of the site this client talks to. */
export declare const manageUrlOf: (client: PopostClient) => string;
export { cloudSyncOffText };
