import type { Runtime } from '../runtime';
export declare const UPDATE_DIR = "update";
export declare const HOUR_MS = 3600000;
export declare const DAY_MS: number;
/** A lock or a started attempt older than this belongs to a process that died. */
export declare const STALE_MS: number;
export interface CheckState {
    /** The version the registry's `latest` tag named. */
    readonly latest?: string;
    /** The registry marks `latest` as deprecated: it is announced, and never installed automatically. */
    readonly deprecated?: boolean;
    /** ISO time of the last answer. */
    readonly checkedAt?: string;
    /** ISO time of the last request, answered or not: a failed one is retried after an hour, not on every command. */
    readonly triedAt?: string;
    /** Whether the registry has the version that was running (`false`: a build that was never published is left alone). */
    readonly running?: {
        readonly version: string;
        readonly published: boolean;
    };
    /** The notice last shown, so one version is announced once a day and not by every command. */
    readonly noticed?: {
        readonly version: string;
        readonly at: string;
    };
}
export type AttemptStatus = 'started' | 'ok' | 'skill-failed' | 'failed';
export interface AttemptState {
    /** The version the update was to install. */
    readonly version: string;
    /** The version that started it. */
    readonly from: string;
    readonly startedAt: string;
    readonly finishedAt?: string;
    /** `skill-failed`: the command line was updated, the agents' Skill copies were not. */
    readonly status: AttemptStatus;
    readonly reason?: string;
    /** The outcome was told to the user once. */
    readonly reported?: boolean;
}
export interface SettingsState {
    readonly auto?: boolean;
}
export interface LockState {
    readonly pid: number;
    readonly at: string;
}
export interface UpdatePaths {
    readonly dir: string;
    readonly check: string;
    readonly attempt: string;
    readonly settings: string;
    readonly lock: string;
    readonly log: string;
    readonly running: string;
}
/** `undefined` when this host has no persistent popost home. */
export declare const updatePaths: (rt: Runtime) => UpdatePaths | undefined;
export declare const readState: <T extends object>(rt: Runtime, file: string) => Promise<T | null>;
/** True when the file was written. */
export declare const writeState: (rt: Runtime, file: string, value: object) => Promise<boolean>;
export declare const removeState: (rt: Runtime, file: string) => Promise<void>;
/** Milliseconds since an ISO time; infinite when there is none or it cannot be read (so "long ago"). */
export declare const since: (rt: Runtime, iso: string | undefined) => number;
/** An environment switch that is on: set to anything but nothing, `0`, `false`, `no` or `off`. */
export declare const switchedOn: (value: string | undefined) => boolean;
/**
 * The update lock: one process updates at a time. Taken by creating the file exclusively. A lock whose process is
 * gone, or that is older than half an hour, is a leftover and is replaced: it is moved away under a name of its own
 * (one process wins the rename), what was moved is compared with what was judged stale (another process may have taken
 * the lock in between: then it is put back), and the new lock is again created exclusively. After any of this the lock
 * must name this process when read back. False when another update holds it.
 */
export declare const takeLock: (rt: Runtime, paths: UpdatePaths) => Promise<boolean>;
/** The lock file names this process: asked again directly before the installation is replaced. */
export declare const ownsLock: (rt: Runtime, paths: UpdatePaths) => Promise<boolean>;
/** The live process that holds the lock, or null (no lock, or a leftover). */
export declare const lockHolder: (rt: Runtime, paths: UpdatePaths) => Promise<LockState | null>;
export declare const releaseLock: (rt: Runtime, paths: UpdatePaths) => Promise<void>;
export interface RunningState {
    readonly pid: number;
    /** The package directory the process runs from: only processes of the same installation count. */
    readonly root: string;
    readonly command: string;
    readonly at: string;
}
/** Notes that this process is running a command, until `unregisterRunning`. A process that dies leaves a file that is cleared later. */
export declare const registerRunning: (rt: Runtime, paths: UpdatePaths, command: string) => Promise<void>;
export declare const unregisterRunning: (rt: Runtime, paths: UpdatePaths) => Promise<void>;
/** The other live popost processes of this installation (a long render, an editor or Studio service); clears leftovers. */
export declare const othersRunning: (rt: Runtime, paths: UpdatePaths) => Promise<RunningState[]>;
