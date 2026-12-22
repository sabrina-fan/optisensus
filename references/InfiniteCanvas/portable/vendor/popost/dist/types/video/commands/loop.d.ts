import { type Commands } from './shared';
export declare const loopCommands: Commands;
/** Command groups with commands of their own, e.g. `popost video template fill`. */
export declare const loopGroups: Readonly<Record<string, Commands>>;
