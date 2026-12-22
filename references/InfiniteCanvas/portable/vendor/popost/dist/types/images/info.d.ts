/**
 * `image info --file a.png b.jpg`: format, pixel size, transparency and byte size of picture files, so that nobody probes
 * for `identify`, `file` or a one-liner to learn them. A file that cannot be read or is not a picture is reported on its
 * own entry and does not stop the others.
 */
import { type PictureInfo } from '../core/image-info';
import type { Runtime } from '../runtime';
export type PictureEntry = {
    file: string;
    bytes: number;
} & PictureInfo | {
    file: string;
    ok: false;
    error: string;
};
export declare const describeFile: (rt: Runtime, file: string, dir?: string) => Promise<PictureEntry>;
