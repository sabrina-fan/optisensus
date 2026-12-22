import type { PopostClient } from '../providers/api';
import { type JsonRecord } from '../providers/base';
import type { Runtime } from '../runtime';
import type { BuiltFeedback } from './bundle';
import type { MediaFile } from './media';
export type MediaState = 'received' | 'missing' | 'invalid';
export interface SentFeedback {
    readonly id: string;
    readonly reference: string;
    readonly receivedAt: string;
    /** What the platform found of each media file, in the order sent; empty from a platform that takes none. */
    readonly media: readonly {
        readonly file: MediaFile;
        readonly state: MediaState;
    }[];
}
/** The body of `POST /feedback`: what the report is, for the team's list; the report itself goes to the upload address. */
export declare const reservation: (rt: Runtime, built: BuiltFeedback, operationKey: string) => JsonRecord;
/** Reserve, upload, complete; once more with the same operation key when the bytes did not arrive. */
export declare const sendFeedback: (rt: Runtime, client: PopostClient, built: BuiltFeedback) => Promise<SentFeedback>;
