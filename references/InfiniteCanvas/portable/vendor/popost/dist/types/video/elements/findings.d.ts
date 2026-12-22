import type { Runtime } from '../../runtime';
import type { RetargetPlan } from '../retarget/index';
import type { ReferenceFacts } from '../template/facts';
import type { TemplatePackage } from '../template/types';
import type { Problem, Project } from '../types';
import { type ReadingExtras } from './main';
/** What the checks need of a shot's reading; picture: the path to show for the picture of the effect's frames. */
/** beats: the fill's caption beats (from 0) that fall in the shot. */
export interface ShotReadingFacts extends ReadingExtras {
    layout?: string;
    frame?: 'full' | 'designed';
    beats?: number[];
    effect?: {
        description: string;
        picture?: string;
        by: 'this' | 'before';
        frames: number;
    };
}
export interface ReadingFacts {
    shots: ShotReadingFacts[];
    dropped: string[];
}
export declare const readingOfTemplate: (pkg: TemplatePackage, picture: (p: string) => string) => ReadingFacts;
/** The facts of a project's record of its template; picture: how a path kept in the record (from the project directory) is shown. */
export declare const readingOfFacts: (f: ReferenceFacts, picture: (p: string) => string) => ReadingFacts;
/** Whether the reading has anything these checks use. */
export declare const hasReading: (rf: ReadingFacts) => boolean;
/** The text of an HTML page as a reader sees it, roughly: scripts and styles left out. */
export declare const pageText: (html: string) => string;
/** The HTML of every scene file named, by its path as named (relative to dir); a file that cannot be read is left out. */
export declare const sceneSources: (rt: Runtime, dir: string, files: readonly string[]) => Promise<Map<string, string>>;
/** The HTML of the scene files of a project's segments (projectDir absolute). */
export declare const projectSceneSources: (rt: Runtime, projectDir: string, project: Project) => Promise<Map<string, string>>;
/** What the reading says of a fill (template check, template fill); scenes: the HTML of its scene files when they were read. */
export declare const fillReadingProblems: (rf: ReadingFacts, fill: RetargetPlan, scenes?: ReadonlyMap<string, string>) => Problem[];
/** What the reading says of a project (video check, template check with the project); scenes: the HTML of its scene files. */
export declare const projectReadingProblems: (rf: ReadingFacts, project: Project, scenes: ReadonlyMap<string, string>) => Problem[];
/** The project's warnings that no fill warning already says, in the same words or for the same shot with the same fix. */
export declare const notSaidBy: (fill: readonly Problem[], project: readonly Problem[]) => Problem[];
