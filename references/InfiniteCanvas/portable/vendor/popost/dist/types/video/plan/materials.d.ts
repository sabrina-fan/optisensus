/**
 * What a plan may use: the footage and the pictures of a directory, each with what a model needs to choose it (its
 * length, its size, and a note about what it shows). Notes come from "materials.json" in that directory, an object
 * from path to note, written by a person or by whatever produced the files.
 */
import type { Runtime } from '../../runtime';
export interface PlanMaterial {
    /** Path relative to the directory, with forward slashes: what a fill writes. */
    file: string;
    kind: 'footage' | 'picture';
    seconds?: number;
    frames?: number;
    fps?: number;
    width?: number;
    height?: number;
    note?: string;
}
export declare const NOTES_FILE = "materials.json";
/** The materials of dir (three levels deep), in path order. A video that cannot be read is listed without a length. */
export declare const listMaterials: (rt: Runtime, dir: string) => Promise<PlanMaterial[]>;
/** One line per material, as the prompt shows them. */
export declare const materialLines: (materials: PlanMaterial[]) => string[];
