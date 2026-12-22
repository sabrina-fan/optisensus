/**
 * A parsed project as the build sees it: every length that follows speech and every footage that plays on set to
 * plain numbers (timeline/follow.ts), from what its clips say (project/said.ts) and their rates (probe). Everything
 * that reads a timeline goes through it: the build (render, Studio, draft export, check), the Studio's edits, and the
 * commands that only want the video's length or its cuts (music, compare). A project with fixed lengths is returned as
 * it is, and nothing is read for it.
 */
import type { Runtime } from '../../runtime';
import type { FootageInfo, Project } from '../types';
import { type SaidTable, type Settled } from '../timeline/follow';
/** projectDir: as typed, against rt.cwd. footage: what the build already read of the video materials, when it has. */
export declare const settleOnDisk: (rt: Runtime, project: Project, projectDir: string, footage?: Readonly<Record<string, FootageInfo>>) => Promise<Settled & {
    said?: SaidTable;
}>;
/** The video.json of a project directory, parsed and settled; undefined when it cannot be read or parsed. */
export declare const readSettled: (rt: Runtime, projectDir: string) => Promise<Project | undefined>;
