import type { Runtime } from '../../runtime';
import { type CacheSizes } from '../cache/project';
import { type Commands } from './shared';
/** For doctor: what the caches of the project in the working directory take, when there is one. */
export declare const projectCache: (rt: Runtime) => Promise<(CacheSizes & {
    project: string;
    note: string;
}) | undefined>;
export declare const cleanCommands: Commands;
