import { type CloudMode } from '../cloud/service';
import type { Project } from '../core/project';
import type { Runtime } from '../runtime';
/** The editor build's version (`packages/canvas-editor/src/version.ts`); a service of another version is not reused. */
export declare const EDITOR_VERSION = "4.1.3";
/** Written by `serve` itself (so a service the host started is found) and again by `present` with the pid it spawned. */
export declare const recordService: (rt: Runtime, root: string, url: string, pid?: number) => Promise<void>;
export declare const editorInfo: (project: Project) => {
    schema: string;
    version: string;
    projectId: string;
    projectIdentity: string;
    capabilities: string[];
};
/** What the handoff says about cloud save: how this service syncs and, once it did, where the work is on the web. */
export interface CloudHandoff {
    readonly mode: CloudMode;
    readonly state: string;
    readonly webUrl?: string;
    readonly deckId?: string;
    /** Paused (and a service with a connected account): the page on popost.ai where the account's cloud-sync switch is. */
    readonly manageUrl?: string;
    readonly error?: {
        readonly code: string;
        readonly message: string;
    };
}
export declare const handoff: (rt: Runtime, project: Project, origin: string, host?: string, reused?: boolean, cloud?: CloudHandoff) => Record<string, unknown>;
/**
 * Reuse this project's running editor service or start a detached one, and describe how to open it. `pausedAt`: the
 * account's cloud-sync switch was just read as off (the page that has it); the handoff says `paused` even when the
 * service has not read it yet.
 */
export declare const presentLocal: (rt: Runtime, project: Project, host: string, port: number, cloud?: boolean, fallback?: CloudHandoff["error"], pausedAt?: string) => Promise<Record<string, unknown>>;
/**
 * `present`: the host's own editor, the workbench tied to a connected account, or a local service. An account whose
 * cloud-sync switch is off gets the local editor with `cloud.mode: 'paused'`: nothing is synced.
 * A host's answer is the command's JSON as it is.
 */
export declare const present: (rt: Runtime, project: Project, host: string, port: number, cloud?: boolean) => Promise<Record<string, unknown>>;
