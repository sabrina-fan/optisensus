import type { Runtime } from '../runtime';
export interface InstalledRole {
    id: string;
    family: string;
    cssPath: string;
    licensePath: string;
    fileCount: number;
    totalBytes: number;
    label: string;
    license: Record<string, unknown>;
    package: string;
    packageVersion: string;
}
export interface InstallResult {
    installed: InstalledRole[];
    manifestPath: string;
    cssAggregatePath: string;
    totalBytes: number;
    totalInstalled: number;
}
/** Install the comma-separated role ids into `projectPath` (created when missing). */
export declare const installProject: (rt: Runtime, rolesCsv: string, projectPath: string) => Promise<InstallResult>;
