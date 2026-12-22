import { Project } from '../core/project';
import type { Runtime } from '../runtime';
import { type SetupContext } from './context';
type Check = Pick<SetupContext, 'rt' | 'spec' | 'dir' | 'specDir' | 'project'>;
export interface OpenedProject {
    readonly project: Project | null;
    /** Why the directory cannot be used as it is. */
    readonly problem?: string;
}
/** The project in `dir`, `null` when there is none yet; a directory that is neither a project nor empty cannot be initialised. */
export declare const openProject: (rt: Runtime, dir: string) => Promise<OpenedProject>;
/** Every problem of the spec that shows only against the disk, in the order of the spec. */
export declare const checkSpec: (ctx: Check, opened: OpenedProject) => Promise<string[]>;
export {};
