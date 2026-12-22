import type { Runtime } from '../../runtime';
import { type Model } from '../plan/model';
import { type Commands } from './shared';
/** The model POPOST_LLM_* names; a missing or broken setting is an error the user can fix. */
export declare const configuredModel: (rt: Runtime) => Model;
/** --brief: the text itself, or a file that holds it. */
export declare const briefOf: (rt: Runtime, given: string) => Promise<string>;
export declare const makeCommands: Commands;
export declare const makeGroups: Readonly<Record<string, Commands>>;
