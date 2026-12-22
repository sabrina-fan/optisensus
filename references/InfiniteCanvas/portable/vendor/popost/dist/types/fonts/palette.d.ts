/**
 * The font library manifest (`assets/fonts/palette.json`): the one list every font menu, install and licence check is
 * built from. The npm package ships the manifest, the per-role CSS and LICENSE files; the `.woff2` files are found next to
 * it when the Skill comes from a checkout, and downloaded otherwise (`source.ts`).
 */
import type { Runtime } from '../runtime';
export interface FontRole {
    id: string;
    label: string;
    family: string;
    cssPath: string;
    licensePath: string;
    fileCount: number;
    totalBytes: number;
    package: string;
    packageVersion: string;
    license: {
        spdx: string;
        path: string;
        sha256: string;
        [key: string]: unknown;
    };
    /** `.woff2` file name -> sha256. */
    assetSha256: Record<string, string>;
    [key: string]: unknown;
}
export interface Palette {
    version: string;
    roles: FontRole[];
    [key: string]: unknown;
}
export interface FontLibrary {
    readonly palette: Palette;
    /** First 12 hex chars of sha256(palette.json): the version segment of the public font bucket. */
    readonly digest: string;
    /** `<skillRoot>/assets/fonts`. */
    readonly dir: string;
}
export declare class FontError extends Error {
    name: string;
}
/** An unknown role id: a caller mistake (HTTP 400), named like the Python `ValueError`. */
export declare class UnknownRoleError extends FontError {
    name: string;
}
export declare const loadLibrary: (rt: Runtime) => Promise<FontLibrary>;
export declare const listRoles: (rt: Runtime) => Promise<FontRole[]>;
