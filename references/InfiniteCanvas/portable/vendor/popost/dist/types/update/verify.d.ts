import type { Runtime } from '../runtime';
export interface RegistryKey {
    readonly keyid: string;
    /** The public key: base64 of the DER SubjectPublicKeyInfo (ECDSA P-256). */
    readonly key: string;
}
/** The signing keys of registry.npmjs.org, as it publishes them at /-/npm/v1/keys (read 2026-12-02). */
export declare const NPM_REGISTRY_KEYS: readonly RegistryKey[];
export interface Release {
    readonly version: string;
    /** `sha512-<base64>`; undefined when the registry names none. */
    readonly integrity?: string;
    readonly signatures: readonly {
        readonly keyid: string;
        readonly sig: string;
    }[];
    readonly deprecated: boolean;
}
/** The registry's entry for one version, from what `npm view popost@<spec> name version deprecated dist --json` printed. */
export declare const readRelease: (stdout: Uint8Array) => Release | null;
/** The sha512 integrity of a file, as the registry writes it. */
export declare const fileIntegrity: (rt: Runtime, file: string) => Promise<string>;
/** The registry npm uses, from npm itself (`npm config get registry`); what the check works out when npm does not say. */
export declare const npmRegistry: (rt: Runtime, npm: readonly string[], cwd: string) => Promise<string>;
export type SignatureCheck = {
    readonly ok: true;
    readonly checked: 'integrity+signature' | 'integrity';
} | {
    readonly ok: false;
    readonly reason: string;
};
/** Step 2 above, for a release whose integrity was already matched against the downloaded file. */
export declare const checkSignature: (rt: Runtime, registry: string, release: Release) => Promise<SignatureCheck>;
