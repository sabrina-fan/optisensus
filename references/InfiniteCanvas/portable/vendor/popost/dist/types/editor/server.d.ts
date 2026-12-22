import { type CloudOptions } from '../cloud/service';
import { Project } from '../core/project';
import type { Runtime } from '../runtime';
import { type ServiceState } from './http-types';
/** A project bundle may be large, but not unbounded. */
export declare const MAX_BODY_BYTES: number;
/** The state of one service: the served project, its previews and its cloud-save state. */
export declare const createServiceState: (rt: Runtime, root: string, cloud?: CloudOptions) => ServiceState;
/** Run calls one after another, so a read-modify-write of the project never interleaves with another. */
export declare const createLock: () => (<T>(fn: () => Promise<T>) => Promise<T>);
/**
 * Serve `project` on `127.0.0.1:<port>` (0 picks a free port) until the process is stopped or `rt.signal` aborts. The
 * first line on stdout is `{"ok": true, "listening": url, "project": dir}`: `present` reads it from the service log.
 */
export declare const serveProject: (rt: Runtime, project: Project, port: number, cloud?: CloudOptions) => Promise<number>;
