import type { Runtime } from '../runtime';
import { type InstallKind } from './install-kind';
export type GlobalInstall = Extract<InstallKind, {
    kind: 'global';
}>;
export declare const MANUAL_COMMAND = "npm install -g popost@latest && popost install --existing";
export interface UpdatePlan {
    /** Where the package is downloaded, checked and installed before the swap. */
    readonly staging: string;
    /** The package inside the staging directory. */
    readonly staged: string;
    /** The directory the package file is downloaded into. */
    readonly packDir: string;
    /** How npm is started; the registry is asked with it too. */
    readonly npmBase: string[];
    /** `npm view`: the registry's entry for the version (its number, integrity, signatures, deprecation). */
    readonly view: string[];
    /** `npm pack`: the exact version as one file in `packDir`. */
    readonly pack: (version: string) => string[];
    /** The downloaded file, whose hash must be the registry's. */
    readonly tarball: (version: string) => string;
    /** `npm install` of that file into the staging directory. */
    readonly npm: (version: string) => string[];
    /** The new command line's `--version`, run from the staging directory before the swap. */
    readonly verify: string[];
    /** The new package's `popost install --existing`, run after the swap. */
    readonly install: string[];
}
/** `spec` is `latest` or an exact version that was read as plain semver; nothing else is ever put on the command line. */
export declare const updatePlan: (rt: Runtime, target: GlobalInstall, spec: string) => Promise<UpdatePlan>;
/** How the package was checked before it replaced the installation (update/verify.ts). */
export type Checked = 'integrity+signature' | 'integrity';
export type UpdateOutcome = 
/** `version` is what is installed now: the running version when the registry had nothing newer. */
{
    readonly status: 'ok';
    readonly version: string;
    readonly install: Record<string, unknown>;
    readonly checked?: Checked;
}
/** The command line is new; the Skill copies are not. */
 | {
    readonly status: 'skill-failed';
    readonly version: string;
    readonly reason: string;
    readonly install?: Record<string, unknown>;
    readonly checked?: Checked;
}
/** `deprecated`: the automatic update stood down for a version the registry marks as deprecated; nothing went wrong. */
 | {
    readonly status: 'failed';
    readonly reason: string;
    readonly deprecated?: boolean;
};
export interface UpdateOptions {
    readonly skipNpm?: boolean;
    /** The automatic update: a deprecated version is not installed. */
    readonly background?: boolean;
    readonly holdSwap?: () => Promise<string | null>;
}
/** The update, with every reason it gives made safe to show: no credentials, no name of the home directory. */
export declare const performUpdate: (rt: Runtime, target: GlobalInstall, spec: string, options?: UpdateOptions) => Promise<UpdateOutcome>;
export declare const restartHint: () => string;
export declare const skillFailedMessage: (version: string, reason: string) => string;
