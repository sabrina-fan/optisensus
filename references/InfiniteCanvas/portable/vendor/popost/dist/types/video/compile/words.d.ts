/**
 * The build step of words: before check and resolve, read the words file of every audio material that names one
 * (types.ts WordsFile) and check its content (project/words.ts). A file outside the project or missing is left out;
 * check reports it with the other files. A video material whose clip was measured (popost video speech-check wrote
 * the words heard in it into <clip>.speech.json) gets those words too, by its id: check holds the captions against
 * every word heard in the video (timeline/spoken.ts). Only audio tracks make words addressable by phrase.
 */
import type { Runtime } from '../../runtime';
import type { Project, WordsInfo } from '../types';
/** What every words file says, by material id: for check (problems) and resolve (frames). projectDir: as typed. */
export declare const loadWords: (rt: Runtime, project: Project, projectDir: string) => Promise<Record<string, WordsInfo>>;
