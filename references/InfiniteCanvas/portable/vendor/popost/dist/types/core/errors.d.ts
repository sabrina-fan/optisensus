/** Input the user can fix. */
export declare class ValueError extends Error {
    name: string;
}
/** A required key is missing from a JSON document. */
export declare class KeyError extends Error {
    readonly key: string;
    name: string;
    constructor(key: string, where?: string);
}
/** A file the user pointed at is missing or is a directory. */
export declare class OsError extends Error {
    readonly code: 'ENOENT' | 'EISDIR';
    readonly path: string;
    name: string;
    constructor(code: 'ENOENT' | 'EISDIR', path: string);
}
