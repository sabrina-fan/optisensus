import type { ProjectContext, Runtime } from '../runtime';
export declare const TASK_ID: RegExp;
export declare const AGENT_SESSION: RegExp;
export declare const TITLE_MAX = 100;
export declare const TASK_FILE = "production/task.json";
/** What makes a folder a video project before it has a task: its project file, its materials, its voices, its agreed clips. */
export declare const VIDEO_MARKS: string[];
export interface ProjectTask {
    readonly dir: string;
    readonly kind: 'image' | 'video';
    /** undefined: the project has no id yet (nothing was sent in it), or the one in its task file does not fit. */
    readonly id?: string;
    readonly title?: string;
}
/** A title as the header carries it: control characters out, spaces collapsed, at most 100 characters of whole code points. */
export declare const cleanTitle: (raw: unknown) => string | undefined;
/** The header value of a title: its URI encoding, undefined when it cannot be encoded (a broken surrogate). */
export declare const encodeTitle: (title: string) => string | undefined;
/**
 * The task of the project in `ctx`; undefined when there is no project there. create: give it an id when it has none
 * (the first request sent in it); otherwise the task may come back without one.
 */
export declare const projectTask: (rt: Runtime, ctx: ProjectContext, create: boolean) => Promise<ProjectTask | undefined>;
/**
 * Names the task of the project at `dir` (`popost usage --title`): the title goes into production/task.json, ahead of
 * every other, with an id when the project has none yet. A folder that is not an image project is a video project.
 * Sends nothing.
 */
export declare const nameTask: (rt: Runtime, dir: string, raw: string) => Promise<ProjectTask>;
/** A title that cannot be set. */
export declare class TaskError extends Error {
    name: string;
}
/** The headers of a request in `rt`'s project; none outside a project, and none that does not fit its pattern. */
export declare const taskHeaders: (rt: Runtime) => Promise<Record<string, string>>;
/** `rt` working in the project at `dir`; title: what the command is about, for a video project without a title. */
export declare const inProject: (rt: Runtime, dir: string, kind?: ProjectContext["kind"], title?: string) => Runtime;
/** The project at or above `path`: the nearest folder that is an image project or has the marks of a video project. */
export declare const enclosingProject: (rt: Runtime, path: string) => Promise<string | undefined>;
/** `rt` working in the project around `path` (an output of the command), or `rt` itself when there is none. */
export declare const aroundPath: (rt: Runtime, path: string | undefined) => Promise<Runtime>;
/** The value of --dir in a command line (`--dir P` or `--dir=P`): the project the command works in. */
export declare const dirArg: (argv: readonly string[]) => string | undefined;
