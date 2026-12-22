import type { Runtime } from '../../runtime';
import type { Project } from '../types';
import { type DraftCaption, type DraftMedia } from './schema';
export interface PreparedDraft {
    directory: string;
    sourceHash: string;
    width: number;
    height: number;
    fps: number;
    duration: number;
    videos: DraftMedia[];
    audio: DraftMedia[];
    captions: DraftCaption[];
    cover: string;
}
/**
 * Include scene source and local dependencies, so editing HTML or CSS cannot reuse a stale baked scene. An overlay is
 * a scene too: it is baked into its segment's video with the footage under it, like everything a segment shows.
 */
export declare const draftSourceHash: (rt: Runtime, dir: string, source: Project) => Promise<string>;
/** Render reusable segments locally; the native installer copies them into the editor's permanent draft folder. */
export declare const prepareDraft: (rt: Runtime, dir: string, source: Project) => Promise<PreparedDraft>;
