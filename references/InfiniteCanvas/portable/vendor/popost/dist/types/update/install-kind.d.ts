import type { Runtime, SelfInstall } from '../runtime';
export declare const PACKAGE_NAME = "popost";
/** What refreshes the Skill copies that exist after the package was replaced by hand. */
export declare const REFRESH_COMMAND = "popost install --existing";
export type InstallKind = {
    readonly kind: 'global';
    readonly root: string;
    readonly prefix: string;
    readonly install: SelfInstall;
}
/** `command`: what the user runs to update with that manager. */
 | {
    readonly kind: 'managed';
    readonly root: string;
    readonly manager: string;
    readonly command: string;
    readonly reason: string;
} | {
    readonly kind: 'host' | 'source' | 'pinned' | 'local';
    readonly root?: string;
    readonly reason: string;
};
export declare const installKind: (rt: Runtime) => Promise<InstallKind>;
/** The directories an update writes: the global `node_modules` (the staging directory, the swap) and the package itself. */
export declare const globalWriteDirs: (rt: Runtime, target: Extract<InstallKind, {
    kind: "global";
}>) => string[];
