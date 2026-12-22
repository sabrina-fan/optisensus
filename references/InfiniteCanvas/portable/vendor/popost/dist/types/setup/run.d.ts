import type { Runtime } from '../runtime';
export interface SetupCall {
    readonly dir: string;
    readonly specPath: string;
    readonly config?: string;
    readonly acceptUnknownCost: boolean;
}
export interface SetupResult {
    readonly document: Record<string, unknown>;
    readonly code: number;
}
export declare const runSetup: (rt: Runtime, call: SetupCall) => Promise<SetupResult>;
