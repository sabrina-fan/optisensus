/**
 * The files of the Skill that `install` copies: exactly what `package.json` `files` publishes (one list, kept in
 * package.json), minus what is useless in a skills directory, plus `package.json` itself (the installed version).
 */
import type { Runtime } from '../runtime';
export interface PackageManifest {
    readonly version: string;
    readonly files: readonly string[];
}
export declare const readManifest: (rt: Runtime, root: string) => Promise<PackageManifest>;
/** Relative paths, with `/` separators, of the files to copy; sorted. */
export declare const listPayload: (rt: Runtime, root: string, files: readonly string[]) => Promise<string[]>;
