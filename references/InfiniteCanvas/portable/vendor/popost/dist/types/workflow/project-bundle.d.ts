import { Project } from '../core/project';
import type { Runtime } from '../runtime';
/** Writes the delivery ZIP (default `exports/project.popost.zip`) and returns its absolute path. */
export declare const exportProject: (project: Project, out?: string) => Promise<string>;
/**
 * Validate the archive, unpack it into a new directory and load it as a project. Names and sizes are checked before
 * anything is written; the project is then loaded and verified in place, and the directory is removed again if that
 * fails (a virtual disk may not support renaming a directory, so there is no staging directory to swap in).
 */
export declare const importProject: (rt: Runtime, data: Uint8Array, destination: string) => Promise<Project>;
