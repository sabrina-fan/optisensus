import type { Runtime } from '../../runtime';
export declare const REFERENCE_INFO = ".studio/reference.json";
export declare const referenceDescriptor: (rt: Runtime, dir: string, file: string) => {
    name: string;
    url?: string;
};
/** A portable reference shared by local previews, cloud synchronization and hosted Studio. */
export declare const savedReference: (rt: Runtime, dir: string) => Promise<string | undefined>;
export declare const prepareReference: (rt: Runtime, dir: string, explicit?: string) => Promise<string | undefined>;
