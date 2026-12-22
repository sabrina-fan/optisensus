export declare const MAX_EXPANDED: number;
export interface ZipEntry {
    name: string;
    size: number;
}
/** Names and expanded sizes in archive order, without inflating anything. */
export declare const listEntries: (data: Uint8Array) => ZipEntry[];
/** Names of entries whose Unix mode says "symbolic link". An archive without a readable directory yields none. */
export declare const symlinkNames: (data: Uint8Array) => Set<string>;
/** Throws a `ValueError` when the archive must not be unpacked. `manifestName` has to be one of its entries. */
export declare const assertSafeArchive: (data: Uint8Array, manifestName: string) => ZipEntry[];
