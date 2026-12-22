/**
 * The reference pictures of an image job. `reference --role …` registers a picture under `reference/<hash>.<ext>`; a
 * job names them by role (`--ref layout`, `--ref identity`, `--ref all`) instead of by those hash names, and a composition
 * job with no `--ref` takes the layout references plus the identity ones. A path that does not exist is an error that lists
 * what is registered, with the likely one when it is a typo.
 */
import type { Project } from '../core/project';
export declare const REF_ROLES: readonly ["layout", "identity", "style", "content"];
export declare const REF_ALL = "all";
interface Registered {
    /** Project-relative, as `reference` printed it. */
    readonly path: string;
    readonly role: string;
}
/** Local reference pictures in the order they were registered (the generated composition reference is not one of them). */
export declare const registeredReferences: (project: Project) => Registered[];
export interface RefOptions {
    /** A composition job with no `--ref` takes the layout and identity references. */
    readonly defaults: boolean;
    /** Most pictures the model takes; only the references a role stands for are cut to it, never a path the caller named. */
    readonly limit: number;
}
export interface RefChoice {
    readonly files: string[];
    readonly notes: string[];
}
/** Whether `given` leaves it to the registered references to fill the list (so the model's reference limit matters). */
export declare const usesRegistered: (project: Project, given: readonly string[], defaults: boolean) => boolean;
/** The reference files of a job, from what `--ref` said (paths, roles, `all`) or, for a composition job, from the defaults. */
export declare const resolveRefs: (project: Project, given: readonly string[], options: RefOptions) => Promise<RefChoice>;
export {};
