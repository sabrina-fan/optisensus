import type { Runtime } from '../../runtime';
export type MaterialProvider = 'popost.ai' | 'external';
export interface MaterialReceipt {
    version: 1;
    pipeline: 'popost video materials';
    provider: MaterialProvider;
    sha256: string;
    requestHash: string;
    continues?: string;
    continueAt?: number;
}
export declare const materialReceiptFile: (clip: string) => string;
export declare const readMaterialReceipt: (rt: Runtime, full: string) => Promise<MaterialReceipt | undefined>;
export interface MaterialProvenance {
    request: object;
    voiceHash?: string;
    dependencies: readonly (readonly [string, string | null])[];
    lines?: readonly object[];
    /** A real generation constraint, never removed by the historical-prompt compatibility path. */
    separateMusic?: true;
}
export declare const materialSignature: (value: MaterialProvenance) => string;
/** Alternatives change only a verified cast-evidence rendering; all other context stays exact. */
export declare const materialSignatures: (value: MaterialProvenance, legacyRequests?: readonly object[]) => string[];
