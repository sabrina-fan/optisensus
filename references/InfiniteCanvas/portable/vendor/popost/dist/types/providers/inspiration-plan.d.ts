import type { Runtime } from '../runtime';
import { type JsonRecord } from './base';
export declare const LIMITS: {
    readonly title: 500;
    readonly text: 20000;
    readonly tags: 50;
    readonly images: 30;
    readonly note: 5000;
    readonly clientId: 64;
};
/** A PostBundle or option problem: nothing has been sent. */
export declare class InputError extends Error {
    name: string;
}
export interface PlanImage extends JsonRecord {
    kind: 'local' | 'remote';
    resourceId: unknown;
    alt?: string;
    path?: string;
    url?: string;
    bytes?: number;
    mimeType?: string;
    sha256?: string;
    fileName?: string;
    width?: number;
    height?: number;
}
export interface ImportPlan {
    post: JsonRecord;
    images: PlanImage[];
    skipped: JsonRecord[];
    clientId: string;
}
export interface PlanOptions {
    note?: string;
    clientId?: string;
    allowIncomplete?: boolean;
}
export declare const publishedAt: (value: unknown) => string | null;
export declare const authorOf: (raw: unknown) => JsonRecord;
export declare const statsOf: (raw: unknown) => JsonRecord;
/** Validates the bundle and maps it to a plan; local images are read, hashed and size-checked here. */
export declare const planImport: (rt: Runtime, bundle: unknown, baseDir: string, options?: PlanOptions) => Promise<ImportPlan>;
