import type { Runtime } from '../../runtime';
import type { DraftTarget } from './schema';
export interface DraftApplication {
    target: DraftTarget;
    label: string;
    supported: boolean;
    usable: boolean;
    appPath?: string;
    executable?: string;
    root?: string;
    running: boolean;
}
export declare const readTarget: (value: unknown) => DraftTarget;
export declare const runNative: (rt: Runtime, argv: string[]) => Promise<string | undefined>;
/** Qt settings escape backslashes and Unicode code units, including custom draft paths. */
export declare const unescapeDraftPath: (value: string) => string;
/** Match the main executable exactly; helper processes and unrelated applications are never termination targets. */
export declare const applicationPids: (rt: Runtime, app: DraftApplication) => Promise<number[]>;
export declare const detectDraftApplication: (rt: Runtime, target: DraftTarget) => Promise<DraftApplication>;
