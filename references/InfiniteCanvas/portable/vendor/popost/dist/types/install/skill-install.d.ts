import type { Runtime } from '../runtime';
export declare const SKILL_DIR_NAME = "popost";
export type InstallStatus = 'installed' | 'updated' | 'reinstalled' | 'up-to-date' | 'would-install' | 'would-update' | 'would-reinstall';
export interface InstallResult {
    readonly skillDir: string;
    readonly status: InstallStatus;
    readonly previousVersion?: string | null;
    readonly files: number;
}
/** Installs into `<skillsDir>/popost`. `up-to-date` when that copy has this package's version (unless `force`). */
export declare const installSkill: (rt: Runtime, skillsDir: string, options: {
    force: boolean;
    dryRun: boolean;
    agent?: string;
}) => Promise<InstallResult>;
