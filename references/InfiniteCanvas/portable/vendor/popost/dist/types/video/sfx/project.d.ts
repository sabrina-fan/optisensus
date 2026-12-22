import type { Runtime } from '../../runtime';
import type { Problem, Project } from '../types';
import { type SfxCatalogue, type SfxSound } from './catalogue';
/** The material id of a sound brought in by `sfx get`. */
export declare const effectMaterialId: (id: string) => string;
export interface PutEffect {
    /** The file in the project, from the project directory. */
    file: string;
    /** The material of video.json that plays it; undefined when the directory has no video.json yet. */
    material?: string;
    /** Whether the material was added now (false: it was there). */
    added: boolean;
    from: 'cache' | 'download';
}
/** Lays a sound of the catalogue at file (from the project directory dir, absolute) with its record, through the cache. */
export declare const layEffect: (rt: Runtime, dir: string, s: SfxSound, file?: string) => Promise<"cache" | "download">;
/** Brings a sound of the catalogue into the project in dir (absolute): its file, its record and its material. */
export declare const putEffect: (rt: Runtime, dir: string, s: SfxSound) => Promise<PutEffect>;
/**
 * The project with the file of every effect material filled in (assets/sfx/<id>.<ext> when it has none), and the
 * problems of the materials that name an effect: one of another kind than audio, an id the catalogue does not have.
 * The catalogue is read only when a material names an effect.
 */
export declare const withEffectFiles: (rt: Runtime, project: Project) => Promise<{
    project: Project;
    problems: Problem[];
}>;
/**
 * Fetches the sounds of the effect materials whose file is not in the project (dir: absolute) from the cache or the
 * catalogue, with their records; a file that is there and is the catalogue's sound gets its record when it has none.
 * Run on a project withEffectFiles filled in. fetched: the ids fetched now.
 */
export declare const fetchEffects: (rt: Runtime, dir: string, project: Project, cat?: SfxCatalogue) => Promise<{
    fetched: string[];
    problems: Problem[];
}>;
