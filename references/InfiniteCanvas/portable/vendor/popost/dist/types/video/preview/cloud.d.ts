import { type CloudDelivery } from '../../cloud/deliver';
import { CloudService, type CloudStatus } from '../../cloud/service';
import type { Runtime } from '../../runtime';
import type { PreviewState } from './protocol';
interface File {
    path: string;
    hash: string;
    bytes: number;
    absolute: string;
}
/**
 * The finished film of a project: the MP4 the last `popost video render` wrote. The render notes where it is
 * (.studio/film.json), and a save carries it with the project under FILM_PATH, so the project in the account shows
 * what was delivered and not only the pieces. A film that is gone, or larger than a file may be, is left out.
 */
export declare const FILM_NOTE = ".studio/film.json";
export declare const FILM_PATH = ".studio/film/final.mp4";
export declare const noteFilm: (rt: Runtime, dir: string, out: string) => Promise<void>;
/**
 * How long one request of a sync may take before it is given up: a minute, plus a second for every MB it carries (the
 * upload of a file) or refers to (the sync of the project, which the platform checks file by file), fifteen minutes at
 * most. Without it a stalled connection would keep `popost video render` from ever returning.
 */
export interface CloudLimits {
    baseMs: number;
    perMbMs: number;
    capMs: number;
}
export declare const CLOUD_LIMITS: CloudLimits;
export declare const cloudTimeoutMs: (bytes: number, limits?: CloudLimits) => number;
/** Only dependencies named by video.json and its scene documents are uploaded. Cache, logs and credentials stay local. */
export declare const projectFiles: (rt: Runtime, dir: string, source: unknown) => Promise<File[]>;
export declare const createVideoCloud: (base: Runtime, dir: string, state: () => Promise<PreviewState>, enabled?: boolean, limits?: CloudLimits) => CloudService;
/**
 * Sync a video project once from a command, with no Studio open (`popost video render`): the Studio's own adapter, so the
 * same files, the same uploads by content hash and the same `.studio/cloud.json`. `undefined` when no account is connected
 * or the host shows projects in its own editor; never throws.
 */
export declare const syncVideoProject: (rt: Runtime, projectDir: string, lang: "zh" | "en", limits?: CloudLimits) => Promise<CloudDelivery | undefined>;
/**
 * `popost cloud push --dir <video project>`: sync it once now, the way `render` does, and with `force` over a web copy
 * edited since the last sync (DECK_CONFLICT otherwise). The caller prints the status; never opens anything.
 */
export declare const pushVideoProject: (rt: Runtime, projectDir: string, options: {
    force: boolean;
    lang?: "zh" | "en";
}) => Promise<CloudStatus>;
export {};
