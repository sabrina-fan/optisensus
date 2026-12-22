/**
 * The script of a project as its timeline plays it, for the check of the finished sound track (sound/soundtrack.ts):
 * every line a speaking clip is asked to say (its speech receipt, <clip>.speech.json) where a use of the clip that
 * sounds plays it, and every line of the voice-over (the words file of its track), in the order they are heard. A
 * clip's line is placed by the words heard in the clip (popost video speech-check, or its observation), else by the
 * slot it was asked for, and counts as played when the use plays at least half of it. With it goes what each clip was
 * heard saying, so that a finding can tell the edit's fault from the clip's own.
 */
import type { Runtime } from '../../runtime';
import type { FootageInfo, Project, Resolved } from '../types';
import type { ProjectScript } from './soundtrack';
/**
 * The script of the project and its speaking uses. dir: the project directory (absolute); footage: what the build read
 * of each video material (its rate and length). languages: what the clips' receipts say they speak, most frequent first.
 */
export declare const projectScript: (rt: Runtime, dir: string, project: Project, r: Resolved, footage: Readonly<Record<string, FootageInfo>>) => Promise<ProjectScript & {
    languages: string[];
}>;
