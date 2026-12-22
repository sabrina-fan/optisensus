import type { Resolved } from '../../types';
/** Native decoding belongs to the interactive preview; export still uses deterministic extracted frames. */
/** onFailed(file): a native-only source (no frame pictures to fall back on) could not be loaded or decoded. */
export declare const nativeFootage: (doc: Document, r: Resolved, onFailed?: (file: string) => void) => {
    sync: (frame: number, playing: boolean, speed: number) => void;
    needsPictures: () => boolean;
    dispose: () => void;
};
