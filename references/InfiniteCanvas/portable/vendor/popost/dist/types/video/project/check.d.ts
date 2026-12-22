/**
 * Checks what the schema cannot express: ids, references, lengths, spans, kinds of materials, files on disk.
 * Every Problem names its JSON path, says what is wrong, lists the allowed values where there is a list, and gives one fix.
 * The check itself reads nothing: readProjectFiles gathers what it needs to know about the files first.
 */
import type { Runtime } from '../../runtime';
import type { FootageInfo, Problem, Project, WordsInfo } from '../types';
/** What checkProject knows about the project's files on disk; readProjectFiles reads it. */
export interface ProjectFiles {
    /** The project directory, as the problems name it. */
    dir: string;
    /** Paths, as video.json writes them, that exist in the directory. */
    present: ReadonlySet<string>;
    /** The source of every scene file that exists, by its path in video.json. */
    scenes: Readonly<Record<string, string>>;
}
/**
 * True when a material's file path leaves the project directory: absolute (with either slash, or a drive letter), or
 * through ".." anywhere it climbs above the start.
 */
export declare const isOutside: (file: string) => boolean;
/** Every file of the project video.json names and the check looks for: material and words files, and scenes. */
export declare const namedFiles: (project: Project) => {
    files: string[];
    scenes: string[];
};
/** Reads what checkProject needs to know about the files of a project in dir (as typed: the problems name it so). */
export declare const readProjectFiles: (rt: Runtime, project: Project, dir: string) => Promise<ProjectFiles>;
/**
 * Problems a schema cannot express. Run it on a project that parseProject accepted. opts.files: what readProjectFiles
 * read from the project directory, to check the files on disk (checkProjectOnDisk reads and checks). opts.footage: what the build step read from the video materials' files (compile/footage.ts probeFootage); without
 * it, the checks that need the source's length and frame rate are skipped. opts.words: what it read from the words
 * files (compile/words.ts loadWords); without it, phrases are not looked up and captions not matched to the words.
 */
export declare const checkProject: (project: Project, opts?: {
    files?: ProjectFiles;
    footage?: Readonly<Record<string, FootageInfo>>;
    words?: Readonly<Record<string, WordsInfo>>;
}) => Problem[];
/** checkProject with the files of the project in dir (as typed) read first. */
export declare const checkProjectOnDisk: (rt: Runtime, project: Project, dir: string, opts?: {
    footage?: Readonly<Record<string, FootageInfo>>;
    words?: Readonly<Record<string, WordsInfo>>;
}) => Promise<Problem[]>;
export declare const hasErrors: (problems: readonly Problem[]) => boolean;
/** One line per problem, for error messages and the CLI. */
export declare const formatProblems: (problems: readonly Problem[]) => string;
