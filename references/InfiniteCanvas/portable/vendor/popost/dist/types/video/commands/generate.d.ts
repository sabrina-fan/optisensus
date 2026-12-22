import { PopostClient } from '../../providers/api';
import { type JsonRecord } from '../../providers/base';
import type { Runtime } from '../../runtime';
import { type Commands } from './shared';
interface Platform {
    readonly client: PopostClient;
    /** The popost section of the private config. */
    readonly config: JsonRecord;
    readonly secrets: string[];
}
/** The client as every platform command builds it: the private config's popost section, then the environment. */
export declare const platform: (rt: Runtime) => Promise<Platform>;
export declare const generateCommands: Commands;
export {};
