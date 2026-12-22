import type { Runtime } from './runtime';
export declare const BASE_URL_ENV = "POPOST_BASE_URL";
export declare const HOME_ENV = "POPOST_HOME";
export declare const CREDENTIALS_DIR = ".popost";
export declare const CREDENTIALS_FILE = "credentials.json";
export interface StoredCredentials {
    readonly apiKey?: string;
    readonly baseUrl?: string;
}
/** The parts of a runtime needed to locate the file (the node runtime asks before its own `Runtime` exists). */
export type CredentialsLocation = Pick<Runtime, 'homeDir' | 'env' | 'path' | 'cwd'>;
export type StoredState = {
    readonly status: 'unsupported';
} | {
    readonly status: 'absent';
    readonly file: string;
} | {
    readonly status: 'ok';
    readonly file: string;
    readonly credentials: StoredCredentials;
} | {
    readonly status: 'corrupt';
    readonly file: string;
    readonly reason: string;
};
/** The directory of the credentials file; `undefined` when the host has no home directory. */
export declare const credentialsDir: (rt: CredentialsLocation) => string | undefined;
export declare const credentialsFile: (rt: CredentialsLocation) => string | undefined;
/** The file's content; `null` when it is not a JSON object with string fields. Empty strings count as absent. */
export declare const parseCredentials: (text: string) => StoredCredentials | null;
/** `env` plus the stored values for the variables that are unset or blank; the environment always wins. */
export declare const applyStoredCredentials: (env: Readonly<Record<string, string | undefined>>, stored: StoredCredentials | null | undefined) => Readonly<Record<string, string | undefined>>;
/** Reads the file through the runtime; never throws (an unreadable file is reported as `corrupt`). */
export declare const readStoredCredentials: (rt: Runtime) => Promise<StoredState>;
/** Replaces the whole file, owner-only; the temporary file is renamed over it so a crash never leaves half a key. */
export declare const writeStoredCredentials: (rt: Runtime, file: string, credentials: StoredCredentials) => Promise<void>;
export declare const clearStoredCredentials: (rt: Runtime, file: string) => Promise<void>;
/** First characters of a key and dots; never more than half of a short key. */
export declare const maskKey: (key: string) => string;
/** The page where the user creates a key: on the origin of the API in use (default https://popost.ai). */
export declare const keyPageUrl: (baseUrl?: string) => string;
/** The one-line next step shown wherever a key is missing; `keyEnv` is the variable the channel reads. */
export declare const keyGuidance: (page: string, keyEnv: string) => string;
